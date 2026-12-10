export const FORMATIONS = {
  line: { name: 'Battle line' },
  wall: { name: 'Shield wall' },
  wedge: { name: 'Cavalry wedge' },
};
export type Formation = keyof typeof FORMATIONS;
