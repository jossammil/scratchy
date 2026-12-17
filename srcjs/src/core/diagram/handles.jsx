// "+" buttons around the one selected flowchart step: each adds a connected
// step on that side. Drawn over the canvas in the editor's own coordinates.
import React, { useEffect, useState } from "react";
import { diagramTag } from "./canvas.js";
import { STEPPED } from "./sync.js";

const SIDES = [
  ["up", "above"],
  ["right", "to the right"],
  ["down", "below"],
  ["left", "to the left"],
];
// Far enough out to clear Excalidraw's resize handles, and above the top one its rotate handle.
const OFFSET = 30,
  TOP_OFFSET = 52;

function handlesFor(api) {
  const s = api.getAppState();
  if (s.viewModeEnabled || s.editingTextElement || s.newElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating)
    return null;
  const ids = Object.keys(s.selectedElementIds || {});
  if (ids.length !== 1) return null;
  const e = api.getSceneElements().find((x) => x.id === ids[0]);
  const t = diagramTag(e);
  if (!e || t?.role !== "node" || !STEPPED.has(t.type) || e.locked) return null;
  const z = s.zoom.value;
  const left = (e.x + s.scrollX) * z,
    top = (e.y + s.scrollY) * z,
    w = e.width * z,
    h = e.height * z;
  return {
    id: e.id,
    what: { mindmap: "subtopic", class: "connected class", er: "connected entity", state: "connected state" }[t.type] || "connected step",
    at: {
      up: [left + w / 2, top - TOP_OFFSET],
      right: [left + w + OFFSET, top + h / 2],
      down: [left + w / 2, top + h + OFFSET],
      left: [left - OFFSET, top + h / 2],
    },
  };
}

const sameSpot = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function StepHandles({ ctrl }) {
  const [spot, setSpot] = useState(null);
  useEffect(() => {
    let off = null,
      gone = false;
    ctrl.ready.then(() => {
      if (gone || !ctrl.api?.onChange) return;
      const check = () => setSpot((old) => {
        const next = handlesFor(ctrl.api);
        return sameSpot(old, next) ? old : next;
      });
      check();
      off = ctrl.api.onChange(check);
    });
    return () => {
      gone = true;
      off?.();
    };
  }, [ctrl]);
  if (!spot) return null;
  return (
    <div className="scratchy-step-handles" style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 3, overflow: "hidden" }}>
      {SIDES.map(([side, words]) => (
        <button
          key={side}
          type="button"
          title={`Add a ${spot.what} ${words}`}
          aria-label={`Add a ${spot.what} ${words}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            ctrl.addStep({ fromId: spot.id, side });
          }}
          style={{
            position: "absolute",
            left: spot.at[side][0] - 11,
            top: spot.at[side][1] - 11,
            width: 22,
            height: 22,
            padding: 0,
            borderRadius: "50%",
            border: "none",
            background: "var(--color-primary, #6965db)",
            color: "#fff",
            font: "600 16px/22px system-ui, sans-serif",
            cursor: "pointer",
            pointerEvents: "auto",
            opacity: 0.85,
            boxShadow: "0 1px 3px rgba(0,0,0,.25)",
          }}
        >
          +
        </button>
      ))}
    </div>
  );
}
