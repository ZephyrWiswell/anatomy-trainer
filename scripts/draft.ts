import { baseOfNode, sideOfNode, sidedAnswer, slug } from '../src/content/naming.ts';
import type { Item, Unit } from '../src/content/types.ts';

const EXCLUDE = [/tooth/i, /incisor/i, /canine/i, /premolar/i, /cartilage/i, /cells of ethmoid/i, /^Sinus of/, /^Sesamoid/];

const SKULL =
  /^((Frontal|Parietal|Occipital|Temporal|Sphenoid|Ethmoid|Nasal|Lacrimal|Zygomatic|Palatine|Inferior nasal concha|Hyoid) bone|Maxilla|Mandible|Vomer|Malleus|Incus|Stapes)$/;
const SPINE_THORAX =
  /^(Vertebra [CTL]\d+|Atlas \(C1\)|Axis \(C2\)|Sacrum|Coccyx|\w+ rib|Manubrium of sternum|Body of sternum|Xiphoid process)$/;
const UPPER =
  /(of hand$|metacarpal|^(Scaphoid|Lunate|Triquetrum|Pisiform|Trapezium|Trapezoid|Capitate|Hamate) bone$|^(Humerus|Radius|Ulna|Clavicle|Scapula)$)/;

const UNITS = [
  { id: 'skull', title: 'Skull, Ossicles & Hyoid', order: 1 },
  { id: 'vertebral-column-thorax', title: 'Vertebral Column & Thoracic Cage', order: 2 },
  { id: 'upper-limb', title: 'Pectoral Girdle & Upper Limb', order: 3 },
  { id: 'lower-limb', title: 'Pelvic Girdle & Lower Limb', order: 4 },
];

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const REGIONS: Record<string, string> = { C: 'cervical', T: 'thoracic', L: 'lumbar' };

const FINGER_NAMES: Record<string, string[]> = {
  second: ['index finger'],
  third: ['middle finger'],
  fourth: ['ring finger'],
  fifth: ['little finger', 'pinky'],
};

const EXTRA_ALIASES: Record<string, string[]> = {
  'Hip bone': ['os coxae', 'coxal bone', 'innominate bone', 'pelvic bone'],
  Malleus: ['hammer'],
  Incus: ['anvil'],
  Stapes: ['stirrup'],
  Clavicle: ['collarbone'],
  Scapula: ['shoulder blade'],
  Patella: ['kneecap'],
  Talus: ['astragalus', 'ankle bone'],
  Calcaneus: ['heel bone'],
  Mandible: ['jaw bone', 'lower jaw'],
  'Manubrium of sternum': ['manubrium'],
  'Body of sternum': ['sternal body', 'gladiolus'],
  'Xiphoid process': ['xiphoid'],
  'Trapezium bone': ['greater multangular'],
  'Trapezoid bone': ['lesser multangular'],
  'Hamate bone': ['unciform'],
  'Inferior nasal concha bone': ['inferior turbinate'],
  Coccyx: ['tailbone'],
  'Atlas (C1)': ['atlas', 'c1', 'c1 vertebra', 'vertebra c1', 'first cervical vertebra'],
  'Axis (C2)': ['axis', 'c2', 'c2 vertebra', 'vertebra c2', 'second cervical vertebra'],
};

export function aliasesFor(base: string): string[] {
  const out = new Set(EXTRA_ALIASES[base] ?? []);
  if (base.endsWith(' bone')) out.add(base.slice(0, -' bone'.length));

  const vertebra = base.match(/^Vertebra ([CTL])(\d+)$/);
  if (vertebra) {
    const [, region, n] = vertebra;
    out.add(`${region}${n}`);
    out.add(`${region}${n} vertebra`);
    out.add(`${ORDINALS[Number(n)]} ${REGIONS[region]} vertebra`);
  }

  const rib = base.match(/^(\w+) rib$/);
  if (rib) {
    const n = ORDINALS.indexOf(rib[1].toLowerCase());
    if (n > 0) out.add(`rib ${n}`);
  }

  const phalanx = base.match(/^(Proximal|Middle|Distal) phalanx of (\w+) finger of (hand|foot)$/);
  if (phalanx) {
    const [, part, nth, limb] = phalanx;
    const first = nth === 'first';
    const digit = limb === 'hand' ? (first ? 'thumb' : `${nth} finger`) : first ? 'great toe' : `${nth} toe`;
    out.add(`${part} phalanx of ${digit}`);
    out.add(`${part} phalanx of ${nth} digit of ${limb}`);
    if (first) out.add(`${part} phalanx of ${limb === 'hand' ? 'pollex' : 'hallux'}`);
    if (limb === 'hand') {
      const common = FINGER_NAMES[nth] ?? [];
      for (const c of common) out.add(`${part} phalanx of ${c}`);
    } else if (nth === 'fifth') {
      out.add(`${part} phalanx of little toe`);
    }
  }

  return [...out].map((a) => a.toLowerCase());
}

function unitFor(base: string): string {
  if (SKULL.test(base)) return 'skull';
  if (SPINE_THORAX.test(base)) return 'vertebral-column-thorax';
  if (UPPER.test(base)) return 'upper-limb';
  return 'lower-limb';
}

function compareItems(a: Item, b: Item): number {
  const rank = (i: Item) => (/phalanx/i.test(i.target.node) ? 1 : 0);
  return (
    rank(a) - rank(b) ||
    baseOfNode(a.target.node).localeCompare(baseOfNode(b.target.node), 'en', { numeric: true }) ||
    (a.side === 'right' ? -1 : 1)
  );
}

export function draftSkeleton(nodeNames: string[]): Unit[] {
  const byUnit = new Map(UNITS.map((u): [string, Item[]] => [u.id, []]));
  for (const node of nodeNames) {
    if (EXCLUDE.some((r) => r.test(node))) continue;
    const base = baseOfNode(node);
    const side = sideOfNode(node);
    byUnit.get(unitFor(base))!.push({
      id: slug(node),
      answer: sidedAnswer(base, side),
      ...(side ? { side } : {}),
      aliases: aliasesFor(base),
      target: { kind: 'mesh', node },
    });
  }
  return UNITS.map((u) => ({ ...u, model: 'skeletal', items: byUnit.get(u.id)!.sort(compareItems) }));
}
