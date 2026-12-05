import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, GitBranch, X } from "lucide-react";
import { Background, Controls, MarkerType, ReactFlow, ReactFlowProvider, type Edge, type Node } from "@xyflow/react";
import { api, formatDate, formatPercent } from "../api";
import type { Decision, EvidenceRecord, GraphNode } from "../types";
import { PageIntro } from "./SharedUI";

function layoutGraphNodes(rawNodes: GraphNode[]): Node[] {
  const columnX: Record<GraphNode["type"], number> = {
    source: 32,
    claim: 290,
    conflict: 550,
    policy: 550,
    decision: 810,
  };
  const columnY: Record<GraphNode["type"], number> = {
    source: 24,
    claim: 24,
    conflict: 24,
    policy: 24,
    decision: 24,
  };
  const stepY = 128;

  return rawNodes.map((node) => {
    const x = columnX[node.type];
    const y = columnY[node.type];
    columnY[node.type] += stepY;
    return {
      id: node.id,
      type: "default",
      position: { x, y },
      data: {
        label: (
          <div className={`flow-card ${node.type}`}>
            <span>{node.type}</span>
            <strong>{node.label}</strong>
            {node.type === "decision" && (
              <small>
                {node.data.confidence ? `${Math.round(Number(node.data.confidence) * 100)}% heuristic` : ""}
              </small>
            )}
          </div>
        ),
      },
      style: { background: "transparent", border: "none", padding: 0, width: 194, boxShadow: "none" },
    };
  });
}

export function EvidenceExplorerPage({ decisions, focusDecision }: { decisions: Decision[]; focusDecision: string }) {
  const [selectedDecision, setSelectedDecision] = useState(focusDecision);
  const [graphData, setGraphData] = useState<{
    nodes: GraphNode[];
    edges: { id: string; source: string; target: string; label: string }[];
  } | null>(null);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (focusDecision) setSelectedDecision(focusDecision);
  }, [focusDecision]);

  useEffect(() => {
    setSelected(null);
    setError("");
    const filter = selectedDecision || undefined;
    void Promise.all([api.graph(filter), api.evidence(filter)])
      .then(([graph, allEvidence]) => {
        setGraphData(graph);
        setEvidence(allEvidence);
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load evidence graph."));
  }, [selectedDecision]);

  const nodes: Node[] = useMemo(() => layoutGraphNodes(graphData?.nodes ?? []), [graphData]);
  const edges: Edge[] = useMemo(
    () =>
      (graphData?.edges ?? []).map((edge) => ({
        ...edge,
        animated: edge.label === "Contradicts",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: edge.label === "Contradicts" ? "#C24141" : edge.label === "Governed by" ? "#64748B" : "#167D78",
        },
        style: {
          stroke: edge.label === "Contradicts" ? "#C24141" : edge.label === "Governed by" ? "#64748B" : "#167D78",
          strokeWidth: edge.label === "Contradicts" ? 1.8 : 1.4,
        },
        labelStyle: { fill: "#172B3A", fontSize: 10, fontWeight: 500 },
        labelBgStyle: { fill: "#FFFFFF", stroke: "#E2E8E5" },
      })),
    [graphData],
  );

  return (
    <>
      <PageIntro
        eyebrow="EVIDENCE PROVENANCE"
        title="Evidence explorer"
        description="Trace how registered evidence sources support claims, interact with policy rules, and inform stored decisions."
        action={
          <div className="graph-legend">
            <span>
              <i className="legend-source" /> Source
            </span>
            <span>
              <i className="legend-claim" /> Claim
            </span>
            <span>
              <i className="legend-conflict" /> Conflict
            </span>
            <span>
              <i className="legend-decision" /> Decision
            </span>
          </div>
        }
      />

      <div className="audit-toolbar panel">
        <label>
          Filter by decision
          <select value={selectedDecision} onChange={(event) => setSelectedDecision(event.target.value)}>
            <option value="">All stored decisions ({decisions.length})</option>
            {decisions.map((decision) => (
              <option key={decision.id} value={decision.id}>
                #{decision.id.slice(0, 8)} · v{decision.version ?? 1} · {decision.outcome} ·{" "}
                {formatDate(decision.created_at)}
              </option>
            ))}
          </select>
        </label>
        <span className="step-count">
          {evidence.length} EVIDENCE ITEM{evidence.length === 1 ? "" : "S"}
        </span>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <AlertTriangle size={17} />
          {error}
        </div>
      )}

      <div className="panel graph-panel">
        {!graphData?.nodes.length ? (
          <div className="graph-empty">
            <div className="empty-chart-icon">
              <GitBranch size={21} />
            </div>
            <h2>No evidence graph available</h2>
            <p>
              Stored source, claim, conflict, policy, and decision relationships appear here once an analysis is run.
            </p>
          </div>
        ) : (
          <div className="graph-layout">
            <div className="graph-canvas">
              <ReactFlowProvider>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  fitView
                  minZoom={0.25}
                  maxZoom={1.5}
                  onNodeClick={(_, node) => setSelected(graphData.nodes.find((entry) => entry.id === node.id) ?? null)}
                  nodesDraggable
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="#D8E0DC" gap={24} />
                  <Controls />
                </ReactFlow>
              </ReactFlowProvider>
            </div>
            {selected && (
              <aside className="node-detail">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">{selected.type.toUpperCase()}</span>
                    <h2>{selected.label}</h2>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Close node details"
                    onClick={() => setSelected(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <pre>{JSON.stringify(selected.data, null, 2)}</pre>
              </aside>
            )}
          </div>
        )}
        <div className="graph-footnote">
          <span>
            <i className="legend-source" /> Source
          </span>
          <span>
            <i className="legend-claim" /> Claim
          </span>
          <span>
            <i className="legend-conflict" /> Conflict
          </span>
          <span>
            <i className="legend-decision" /> Decision
          </span>
          <small>{evidence.length} registered evidence items · reflects stored SQLite records only</small>
        </div>
      </div>

      {evidence.length > 0 && (
        <section className="panel evidence-table-panel">
          <div className="panel-heading">
            <div>
              <h2>Registered evidence ledger</h2>
              <p>
                Source claims stored for {selectedDecision ? `decision #${selectedDecision.slice(0, 8)}` : "all decisions"}
              </p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Claim</th>
                  <th>Value</th>
                  <th>Source</th>
                  <th>Verification</th>
                  <th>Reliability</th>
                  <th>Observed</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {evidence.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.claim}</strong>
                    </td>
                    <td>{item.value}</td>
                    <td>{item.source}</td>
                    <td>
                      <span className={`verification-chip ${item.verification}`}>{item.verification}</span>
                    </td>
                    <td>{formatPercent(item.reliability)}</td>
                    <td className="muted-cell">{item.observed_at || "—"}</td>
                    <td className="muted-cell">#{item.decision_id.slice(0, 8)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
