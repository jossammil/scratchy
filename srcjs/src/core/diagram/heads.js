// What an Excalidraw arrowhead means in each kind of diagram, so a merge
// can tell a changed relationship from an arrow restyled to mean the same.

/** The class diagram relationship end an arrowhead stands for. */
export function markOf(head) {
  if (!head) return null;
  if (head === "triangle" || head === "triangle_outline") return "triangle";
  if (head === "diamond") return "composition";
  if (head === "diamond_outline") return "aggregation";
  if (head === "circle" || head === "circle_outline" || head === "dot") return "lollipop";
  return "arrow";
}

/** The ER cardinality an arrowhead stands for; a plain end is "exactly one", an arrowhead "many". */
export function cardinalityOf(head) {
  if (!head || head === "crowfoot_one" || head === "bar") return "one";
  if (head === "circle" || head === "circle_outline" || head === "dot") return "zeroOne";
  if (head === "crowfoot_one_or_many") return "oneMany";
  return "many";
}
