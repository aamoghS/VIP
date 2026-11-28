export const ROLES = ["Scrum Master", "Driver", "Tracer", "Reporter"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_DUTIES: Record<Role, string> = {
  "Scrum Master": "Keeps time and checks the Definition of Done.",
  Driver: "Reads the code aloud, line by line.",
  Tracer: "Fills in the trace mat as the code is read.",
  Reporter: "Types the answer and the reason.",
};

/** Role held by a seat (0-based) for a story (0-based). Rotates every story. */
export function roleFor(seat: number, storyIndex: number): Role {
  return ROLES[(seat + storyIndex) % ROLES.length];
}

/** Roles held by the member at `index` (0-based, seat order) on a team of `size` for a story. Every role has one holder when size < 4. */
export function rolesFor(index: number, storyIndex: number, size: number): Role[] {
  // An empty team shows plain seats, one role each.
  if (size < 1 || size >= ROLES.length) return [roleFor(index, storyIndex)];
  const held: Role[] = [];
  for (let k = index; k < ROLES.length; k += size) held.push(ROLES[(k + storyIndex) % ROLES.length]);
  return held;
}
