import os
from pathlib import Path

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker


DATABASE_URL = os.getenv("TRUSTCHAIN_DATABASE_URL", "sqlite:///./trustchain.db")
if DATABASE_URL.startswith("sqlite:///") and DATABASE_URL != "sqlite:///:memory:":
    database_path = Path(DATABASE_URL.removeprefix("sqlite:///"))
    database_path.parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def ensure_schema(target_engine=engine) -> None:
    """Create missing tables and backfill newly added columns on existing SQLite databases."""
    Base.metadata.create_all(bind=target_engine)
    if not str(target_engine.url).startswith("sqlite"):
        return

    expected_columns: dict[str, list[tuple[str, str]]] = {
        "decisions": [
            ("user_id", "VARCHAR(36)"),
            ("parent_decision_id", "VARCHAR(36)"),
            ("root_decision_id", "VARCHAR(36)"),
            ("version", "INTEGER NOT NULL DEFAULT 1"),
            ("replay_summary", "JSON"),
        ],
        "audit_events": [
            ("user_id", "VARCHAR(36)"),
        ],
        "calibration_runs": [
            ("user_id", "VARCHAR(36)"),
        ],
        "policy_settings": [
            ("user_id", "VARCHAR(36)"),
            ("max_evidence_age_days", "INTEGER NOT NULL DEFAULT 90"),
            ("version", "INTEGER NOT NULL DEFAULT 1"),
            ("updated_at", "DATETIME"),
        ],
    }

    with target_engine.begin() as connection:
        inspector = inspect(connection)
        existing_tables = set(inspector.get_table_names())
        for table_name, columns in expected_columns.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {col["name"] for col in inspector.get_columns(table_name)}
            for col_name, col_type in columns:
                if col_name not in existing_cols:
                    connection.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
