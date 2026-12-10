/** Atlas-style colors, so each body system is recognizable at a glance. */
const BONE = 0xe9dfc9;
const MUSCLE = 0xc4584b;
const TENDON = 0xe6dfcc; // tendons, fascia, retinacula, bursae: the white connective tissue in muscles
const ARTERY = 0xd0353b;
const VEIN = 0x4a6cc7;
const NERVE = 0xe9c544;
const CNS = 0xe3c2b4; // brain and spinal cord
const ORGAN = 0xd98f8a;
const LYMPH = 0x8cbf6e;
const LIGAMENT = 0xd8d5c6;

/** The display color for a piece of a model, from the model it belongs to and its name. */
export function colorFor(model: string, name = ''): number {
  switch (model) {
    case 'skeletal':
      return BONE;
    case 'muscular':
      return /tendon|fascia|retinacul|aponeuros|bursa|sheath|ligament/i.test(name) ? TENDON : MUSCLE;
    case 'cardiovascular':
      return /vein|venous|sinus|vena/i.test(name) ? VEIN : ARTERY;
    case 'nervous':
      return /brain|cerebr|cerebell|gyrus|sulcus|lobe|cortex|spinal cord|horn of|white matter|gray matter|grey matter|nucleus|thalam|pons|medulla|midbrain|ventricle|dura|arachnoid|pia/i.test(name)
        ? CNS
        : NERVE;
    case 'visceral':
      return ORGAN;
    case 'lymphatic':
      return LYMPH;
    case 'joints':
      return LIGAMENT;
    default:
      return BONE;
  }
}
