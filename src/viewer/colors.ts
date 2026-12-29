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
// Eye parts, so the layers of the eyeball read apart from each other and from nerves.
const SCLERA = 0xf1ede4;
const IRIS = 0x5f86b3;
const RETINA = 0xd9776c;
const CLEAR = 0xc9dbe6; // cornea, lens, vitreous body, chambers

const REGION = 0x2f9e9a; // cavities, regions and planes: a teal no body system uses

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
      if (/sclera/i.test(name)) return SCLERA;
      if (/iris/i.test(name)) return IRIS;
      if (/retina/i.test(name)) return RETINA;
      if (/cornea|lens|vitreous|chamber of eyeball|zonular|segment of eyeball/i.test(name)) return CLEAR;
      if (/lacrimal|tympanic|cochlea\b|vestibule\b|auditory tube|suspensory ligament of eyeball/i.test(name)) return ORGAN;
      return /brain|cerebr|cerebell|gyr|sulc|lobe|lobule|cortex|spinal cord|horn of|white matter|gray matter|grey matter|nucle|thalam|pons|medulla|midbrain|ventricle|dura|arachnoid|pia|lat_fis|insula|pole|cuneus|callosum|commissure|fornix|septum pellucidum|stria|hippocamp|amygdal|putamen|pallidus|caudate|habenula|geniculate|colliculus|chiasm|optic tract|peduncle|olive|pyramid|vermis|culmen|declive|lingula|flocculus|tonsil of cerebellum|aqueduct|central canal|choroid plexus|falx|tentorium|mamillary|fasciculus|tract\b|interpeduncular|temporal plane|substance|reticular/i.test(name)
        ? CNS
        : NERVE;
    case 'visceral':
      return ORGAN;
    case 'lymphatic':
      return LYMPH;
    case 'regions':
      return REGION;
    case 'joints':
      return LIGAMENT;
    default:
      return BONE;
  }
}
