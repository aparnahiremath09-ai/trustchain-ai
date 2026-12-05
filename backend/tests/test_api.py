import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

from trustchain.database import Base, get_db
from trustchain.main import app


@pytest.fixture
def client(tmp_path):
    test_engine = create_engine(
        f"sqlite:///{tmp_path / 'test.db'}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=test_engine)
    test_session = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)

    def override_get_db():
        db = test_session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    test_engine.dispose()


@pytest.fixture
def auth_headers(client):
    response = client.post("/api/auth/login", json={
        "email": "analyst@trustchain.ai",
        "password": "TrustChain123!",
    })
    assert response.status_code == 200
    token = response.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_is_public_and_protected_routes_require_auth(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert client.get("/api/evaluation").status_code == 401
    assert client.get("/api/decisions").status_code == 401
    assert client.get("/api/policies").status_code == 401


def test_cors_allows_alternate_local_vite_ports(client):
    preflight = client.options(
        "/api/auth/login",
        headers={
            "Origin": "http://127.0.0.1:5174",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://127.0.0.1:5174"


def test_production_mode_disables_default_demo_password(client, monkeypatch):
    monkeypatch.setenv("TRUSTCHAIN_ENV", "production")
    monkeypatch.delenv("TRUSTCHAIN_DEMO_EMAIL", raising=False)
    monkeypatch.delenv("TRUSTCHAIN_DEMO_PASSWORD", raising=False)

    cfg = client.get("/api/auth/config")
    assert cfg.status_code == 200
    assert cfg.json()["demo_enabled"] is False
    assert cfg.json()["demo_email"] is None

    rejected = client.post("/api/auth/login", json={
        "email": "analyst@trustchain.ai",
        "password": "TrustChain123!",
    })
    assert rejected.status_code == 401


def test_user_isolation_prevents_cross_user_access(client):
    user_a = client.post("/api/auth/register", json={
        "name": "User Alpha",
        "email": "alpha@trustchain.ai",
        "password": "PasswordAlpha1!",
    })
    user_b = client.post("/api/auth/register", json={
        "name": "User Beta",
        "email": "beta@trustchain.ai",
        "password": "PasswordBeta1!",
    })
    assert user_a.status_code == 201 and user_b.status_code == 201
    headers_a = {"Authorization": f"Bearer {user_a.json()['token']}"}
    headers_b = {"Authorization": f"Bearer {user_b.json()['token']}"}

    created = client.post("/api/decisions", headers=headers_a, json={
        "monthly_income": 5500, "monthly_debt": 500, "requested_loan": 12000,
        "employment_months": 36, "payment_history": "good",
        "evidence": [{"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.95}],
    })
    assert created.status_code == 201
    decision_id = created.json()["id"]

    client.put("/api/policies", headers=headers_a, json={
        "minimum_income": 3000,
        "maximum_debt_to_income": 0.35,
        "minimum_employment_months": 12,
        "reject_on_poor_payment_history": True,
        "max_evidence_age_days": 30,
        "note": "Strict user A policy",
    })

    # User B cannot see User A's records or policies
    assert client.get("/api/decisions", headers=headers_b).json() == []
    assert client.get(f"/api/decisions/{decision_id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/decisions/{decision_id}/trace", headers=headers_b).status_code == 404
    assert client.get(f"/api/decisions/{decision_id}/replays", headers=headers_b).status_code == 404
    assert client.post(f"/api/decisions/{decision_id}/replay", headers=headers_b, json={"evidence": []}).status_code == 404
    assert client.post(f"/api/decisions/{decision_id}/feedback", headers=headers_b, json={"actual_outcome": "APPROVE"}).status_code == 404
    assert client.get("/api/evidence", params={"decision_id": decision_id}, headers=headers_b).status_code == 404
    assert client.get("/api/graph", params={"decision_id": decision_id}, headers=headers_b).status_code == 404
    assert client.get("/api/audit-events", params={"decision_id": decision_id}, headers=headers_b).status_code == 404
    assert client.get("/api/policies", headers=headers_b).json()["policies"]["minimum_income"] == 1800


def test_decision_replay_preserves_original_and_explains_changes(client, auth_headers):
    original = client.post("/api/decisions", headers=auth_headers, json={
        "monthly_income": 5200, "monthly_debt": 400, "requested_loan": 10000,
        "employment_months": 36, "payment_history": "good", "scenario": "conflicting",
        "evidence": [
            {"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "active", "source": "Employer", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "inactive", "source": "Payroll", "verification": "verified", "reliability": 0.8},
        ],
    })
    assert original.status_code == 201
    v1 = original.json()
    assert v1["outcome"] == "REVIEW"
    assert v1["version"] == 1

    replayed = client.post(f"/api/decisions/{v1['id']}/replay", headers=auth_headers, json={
        "note": "Payroll corrected stale entry",
        "evidence": [
            {"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "active", "source": "Employer", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "active", "source": "Payroll", "verification": "verified", "reliability": 0.95},
        ],
    })
    assert replayed.status_code == 201
    v2 = replayed.json()
    assert v2["version"] == 2
    assert v2["parent_decision_id"] == v1["id"]
    assert v2["outcome"] == "APPROVE"
    assert v2["confidence"] > v1["confidence"]
    assert v2["replay_summary"]["outcome_changed"] is True
    assert v2["replay_summary"]["conflicts_delta"]["resolved"] == ["employment"]
    assert len(v2["replay_summary"]["evidence_changes"]["modified"]) == 1

    # Original v1 remains untouched
    v1_refetched = client.get(f"/api/decisions/{v1['id']}", headers=auth_headers).json()
    assert v1_refetched["outcome"] == "REVIEW"
    assert v1_refetched["trace_hash"] == v1["trace_hash"]

    lineage = client.get(f"/api/decisions/{v1['id']}/replays", headers=auth_headers).json()
    assert [item["version"] for item in lineage] == [1, 2]


def test_stale_evidence_detected_by_observed_at_freshness_policy(client, auth_headers):
    response = client.post("/api/decisions", headers=auth_headers, json={
        "monthly_income": 5500, "monthly_debt": 500, "requested_loan": 12000,
        "employment_months": 36, "payment_history": "good",
        "evidence": [
            {
                "claim": "identity",
                "value": "verified",
                "source": "Archived registry",
                "verification": "verified",
                "reliability": 0.95,
                "observed_at": "2020-01-15",
            }
        ],
    })
    assert response.status_code == 201
    decision = response.json()
    assert decision["outcome"] == "REVIEW"
    assert decision["analysis"]["stale_evidence"] == ["identity"]
    assert decision["analysis"]["stale_details"][0]["reason"] == "expired_timestamp"


def test_health_and_empty_dashboard(client, auth_headers):
    assert client.get("/api/health").json()["status"] == "ok"
    response = client.get("/api/evaluation", headers=auth_headers)
    assert response.status_code == 200
    assert "total_decisions" in response.json()


def test_conflicting_evidence_requires_review_and_trace_exists(client, auth_headers):
    response = client.post("/api/decisions", headers=auth_headers, json={
        "monthly_income": 5200, "monthly_debt": 400, "requested_loan": 10000,
        "employment_months": 36, "payment_history": "good", "scenario": "conflicting",
        "evidence": [
            {"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "active", "source": "Employer", "verification": "verified", "reliability": 0.9},
            {"claim": "employment", "value": "inactive", "source": "Payroll", "verification": "verified", "reliability": 0.8},
        ],
    })
    assert response.status_code == 201
    decision = response.json()
    assert decision["outcome"] == "REVIEW"
    assert decision["analysis"]["conflicts"]
    assert len(client.get(f"/api/decisions/{decision['id']}/trace", headers=auth_headers).json()["trace_hash"]) == 64
    graph = client.get("/api/graph", params={"decision_id": decision["id"]}, headers=auth_headers).json()
    assert any(edge["label"] == "Contradicts" for edge in graph["edges"])


def test_feedback_prevents_duplicate_submission(client, auth_headers):
    created = client.post("/api/decisions", headers=auth_headers, json={
        "monthly_income": 4000, "monthly_debt": 200, "requested_loan": 5000,
        "employment_months": 24, "payment_history": "good",
        "evidence": [{"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.9}],
    }).json()
    feedback = {"actual_outcome": "APPROVE", "note": "Synthetic observed outcome."}
    assert client.post(f"/api/decisions/{created['id']}/feedback", headers=auth_headers, json=feedback).status_code == 201
    assert client.post(f"/api/decisions/{created['id']}/feedback", headers=auth_headers, json=feedback).status_code == 409


def test_policy_configuration_persists_with_history(client, auth_headers):
    updated = client.put("/api/policies", headers=auth_headers, json={
        "minimum_income": 2200,
        "maximum_debt_to_income": 0.4,
        "minimum_employment_months": 8,
        "reject_on_poor_payment_history": False,
        "max_evidence_age_days": 60,
        "note": "Tightened DTI and freshness window",
    })
    assert updated.status_code == 200
    assert client.get("/api/policies", headers=auth_headers).json()["policies"]["minimum_income"] == 2200
    history = client.get("/api/policies/history", headers=auth_headers).json()
    assert len(history) == 1
    assert history[0]["version"] == 2
    assert history[0]["note"] == "Tightened DTI and freshness window"

    decision = client.post("/api/decisions", headers=auth_headers, json={
        "monthly_income": 4000, "monthly_debt": 200, "requested_loan": 5000,
        "employment_months": 24, "payment_history": "poor",
        "evidence": [{"claim": "identity", "value": "verified", "source": "Registry", "verification": "verified", "reliability": 0.9}],
    }).json()
    assert decision["outcome"] == "REVIEW"
    assert decision["analysis"]["negative_evidence"] == ["payment_history:poor"]
    assert decision["analysis"]["policy_rules"]


def test_benchmark_evaluation_and_report_endpoints(client, auth_headers):
    benchmark = client.get("/api/evaluation/benchmark", headers=auth_headers)
    assert benchmark.status_code == 200
    data = benchmark.json()
    assert data["total_cases"] >= 20
    assert data["accuracy"] >= 0.9
    assert data["conflict_detection"]["f1"] >= 0.9

    report = client.get("/api/evaluation/report", headers=auth_headers)
    assert report.status_code == 200
    assert "benchmark" in report.json()

    dataset = client.get("/api/datasets/synthetic", headers=auth_headers)
    assert dataset.status_code == 200
    assert len(dataset.json()["cases"]) >= 20


def test_calibration_without_decisions_is_audited(client, auth_headers):
    calibration = client.post("/api/evaluation/calibrate", headers=auth_headers)
    assert calibration.status_code == 201
    event = client.get("/api/audit-events", headers=auth_headers).json()[0]
    assert event["event_type"] == "calibration_run_recorded"
    assert event["record_id"] == f"calibration:{calibration.json()['id']}"


def test_demo_login_and_register_logout_flow(client):
    accepted = client.post("/api/auth/login", json={
        "email": "analyst@trustchain.ai",
        "password": "TrustChain123!",
    })
    assert accepted.status_code == 200
    body = accepted.json()
    assert body["authenticated"] is True
    assert body["user"]["email"] == "analyst@trustchain.ai"
    assert body["token"]

    rejected = client.post("/api/auth/login", json={
        "email": "analyst@trustchain.ai",
        "password": "incorrect-password",
    })
    assert rejected.status_code == 401

    registered = client.post("/api/auth/register", json={
        "name": "Alex Rivera",
        "email": "alex@trustchain.ai",
        "password": "Password123!",
    })
    assert registered.status_code == 201
    reg_body = registered.json()
    assert reg_body["user"]["initials"] == "AR"
    headers = {"Authorization": f"Bearer {reg_body['token']}"}

    duplicate = client.post("/api/auth/register", json={
        "name": "Alex Rivera",
        "email": "alex@trustchain.ai",
        "password": "Password123!",
    })
    assert duplicate.status_code == 409

    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "alex@trustchain.ai"

    logged_out = client.post("/api/auth/logout", headers=headers)
    assert logged_out.status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_profile_update_password_change_and_session_management(client):
    reg = client.post("/api/auth/register", json={
        "name": "Morgan Lee",
        "email": "morgan@trustchain.ai",
        "password": "InitialPass123!",
    })
    assert reg.status_code == 201
    token1 = reg.json()["token"]
    headers1 = {"Authorization": f"Bearer {token1}"}

    login2 = client.post("/api/auth/login", json={
        "email": "morgan@trustchain.ai",
        "password": "InitialPass123!",
    })
    assert login2.status_code == 200
    token2 = login2.json()["token"]
    headers2 = {"Authorization": f"Bearer {token2}"}

    sessions = client.get("/api/auth/sessions", headers=headers2).json()
    assert len(sessions) == 2

    updated = client.put("/api/auth/profile", headers=headers2, json={
        "name": "Morgan K. Lee",
        "role": "Lead risk auditor",
    })
    assert updated.status_code == 200
    assert updated.json()["user"]["initials"] == "ML"
    assert updated.json()["user"]["role"] == "Lead risk auditor"

    # Changing password revokes other sessions (token1) while keeping current (token2)
    pw = client.post("/api/auth/password", headers=headers2, json={
        "current_password": "InitialPass123!",
        "new_password": "UpdatedPass456!",
    })
    assert pw.status_code == 200
    assert client.get("/api/auth/me", headers=headers1).status_code == 401
    assert client.get("/api/auth/me", headers=headers2).status_code == 200
