import { targetNodes, type Unit } from '../content/types.ts';

/** One loose bone (or a group handled as one, like "Right ribs"). */
export interface BuildPiece {
  name: string;
  /** Nodes of the skeletal model. */
  nodes: string[];
  /** Looks so much like its neighbors that it can't be told apart without its name (ribs, vertebrae, finger bones). */
  lookalike: boolean;
}

export interface Puzzle {
  id: string;
  title: string;
  pieces: BuildPiece[];
  /** Bones that are already in place, to work from. */
  given: string[];
  /** Where it's seen from at first; the front if left out. */
  view?: 'top';
}

const LOOKALIKE = /\b(rib|vertebra|atlas|axis|phalanx|metacarpal|metatarsal)\b/i;
const EAR = /^(Incus|Malleus|Stapes)\./; // inside the temporal bone, and too small to place

/** Pieces the course doesn't name but that belong to a bone: teeth, and the cartilage at the front of the ribs. */
function attachedTo(node: string, all: readonly string[]): string[] {
  const side = /\.[lr]$/.exec(node)?.[0] ?? '';
  const tooth = /(incisor|canine|premolar|molar tooth)\.[lr]$/;
  if (node === 'Mandible') return all.filter((n) => n.startsWith('Lower ') && tooth.test(n));
  if (node === `Maxilla${side}`) return all.filter((n) => n.startsWith('Upper ') && tooth.test(n) && n.endsWith(side));
  if (/ rib\.[lr]$/.test(node)) return all.filter((n) => n.toLowerCase() === `costal cartilage of ${node.toLowerCase()}`);
  return [];
}

/** The skeleton puzzles, made from the four skeleton units. `modelNodes` lists every piece in the skeletal model. */
export function buildPuzzles(units: Unit[], modelNodes: readonly string[]): Puzzle[] {
  const bones = (unitId: string): BuildPiece[] =>
    (units.find((u) => u.id === unitId)?.items ?? [])
      .filter((i) => i.target.kind === 'mesh' && !EAR.test(i.target.node))
      .map((i) => ({
        name: i.answer,
        nodes: targetNodes(i.target).flatMap((n) => [n, ...attachedTo(n, modelNodes)]),
        lookalike: LOOKALIKE.test(i.answer),
      }));
  const skull = bones('skull');
  const trunk = bones('vertebral-column-thorax');
  const arm = bones('upper-limb');
  const leg = bones('lower-limb');
  const pick = (from: BuildPiece[], test: RegExp) => from.filter((p) => test.test(p.nodes[0]));
  const nodes = (from: BuildPiece[]) => from.flatMap((p) => p.nodes);
  const group = (name: string, from: BuildPiece[]): BuildPiece => ({ name, nodes: nodes(from), lookalike: false });
  const sides = [['Right', /\.r$/], ['Left', /\.l$/]] as const;
  const bySide = (from: BuildPiece[], side: RegExp) => from.filter((p) => side.test(p.nodes[0]));

  const LONG_ARM = /^(Clavicle|Scapula|Humerus|Radius|Ulna)\./;
  const LONG_LEG = /^(Hip bone|Femur|Patella|Tibia|Fibula)\./;
  const armBones = pick(arm, LONG_ARM);
  const legBones = pick(leg, LONG_LEG);
  const handBones = arm.filter((p) => !armBones.includes(p));
  const footBones = leg.filter((p) => !legBones.includes(p));
  const hands = sides.map(([side, test]) => group(`${side} hand`, bySide(handBones, test)));
  const feet = sides.map(([side, test]) => group(`${side} foot`, bySide(footBones, test)));

  const ribs = pick(trunk, / rib\./);
  const sternum = pick(trunk, /sternum|^Xiphoid/);
  const spine = trunk.filter((p) => !ribs.includes(p) && !sternum.includes(p));
  const thoracic = pick(spine, /^Vertebra T/);
  const cranium = skull.filter((p) => !/^(Mandible|Hyoid)/.test(p.nodes[0]));

  /** In a puzzle of one hand or foot, "Right" and "of hand" go without saying: "Middle phalanx of second toe". */
  const short = (from: BuildPiece[]): BuildPiece[] => from.map((p) => {
    const name = p.name.replace(/^Right /, '').replace(/ finger of foot$/, ' toe').replace(/ of hand$/, '');
    return { ...p, name: name.charAt(0).toUpperCase() + name.slice(1) };
  });

  const puzzles: Puzzle[] = [
    {
      id: 'whole', title: 'Whole skeleton', given: [],
      pieces: [
        group('Skull', cranium), ...pick(skull, /^Mandible/),
        group('Cervical vertebrae', pick(spine, /^(Atlas|Axis|Vertebra C)/)), group('Thoracic vertebrae', thoracic), group('Lumbar vertebrae', pick(spine, /^Vertebra L/)),
        group('Sacrum and coccyx', pick(spine, /^(Sacrum|Coccyx)/)), group('Sternum', sternum),
        ...sides.map(([side, test]) => group(`${side} ribs`, bySide(ribs, test))),
        ...armBones, ...hands, ...legBones, ...feet,
      ],
    },
    { id: 'skull', title: 'Skull', pieces: skull, given: [] },
    { id: 'spine', title: 'Spine', pieces: spine, given: [] },
    { id: 'ribs', title: 'Rib cage', pieces: [...sternum, ...ribs], given: nodes(thoracic) },
    { id: 'arms', title: 'Shoulders & arms', pieces: [...armBones, ...hands], given: [...nodes(sternum), ...nodes(ribs), ...nodes(thoracic)] },
    { id: 'hand', title: 'Right hand', pieces: short(bySide(handBones, /\.r$/)), given: nodes(bySide(pick(armBones, /^(Radius|Ulna)/), /\.r$/)) },
    { id: 'legs', title: 'Hips & legs', pieces: [...legBones, ...feet], given: nodes(pick(spine, /^(Vertebra L|Sacrum|Coccyx)/)) },
    { id: 'foot', title: 'Right foot', view: 'top', pieces: short(bySide(footBones, /\.r$/)), given: nodes(bySide(pick(legBones, /^(Tibia|Fibula)/), /\.r$/)) },
  ];
  return puzzles.filter((p) => p.pieces.length > 0);
}
