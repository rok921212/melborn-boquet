/** Maps a catalogue flowerTypeName to a procedural shape key (shared by the 3D kits and 2D glyphs). */
export const FLOWER_SHAPES = ["rose", "peony", "tulip", "lisianthus", "gypsophila", "eucalyptus"] as const;
export type FlowerShape = (typeof FLOWER_SHAPES)[number] | "generic";

export function shapeFor(flowerTypeName: string): FlowerShape {
  const name = flowerTypeName.toLowerCase();
  return FLOWER_SHAPES.find((k) => name.includes(k)) ?? "generic";
}
