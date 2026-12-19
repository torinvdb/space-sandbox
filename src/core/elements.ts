// The elements, 1 to 118.
//
// Atomic weights: IUPAC standard atomic weights 2021 (abridged, Prohaska et al. 2022),
// densities in g/cm^3 at 20 C (gases as liquids at their boiling points) from the
// CRC Handbook via the public domain periodictable package (Kienzle, NIST).
// Solar abundances: present-day photosphere, Asplund et al. (2009), as log10 of
// atoms per 10^12 hydrogen atoms, for the elements that build planets.
// Generated once from those sources; see REFERENCES.md.

export interface Element {
  z: number;
  symbol: string;
  name: string;
  /** Standard atomic weight, g/mol. For elements with no stable isotope, the mass number of the longest lived one. */
  mass: number;
  /** g/cm^3 at 20 C, or null where unknown. */
  density: number | null;
  period: number;
  /** Group 1 to 18, or null for the lanthanides and actinides. */
  group: number | null;
  /** Column 0 to 14 in the lanthanide or actinide row, or null. */
  fColumn: number | null;
  block: 's' | 'p' | 'd' | 'f';
  category: string;
  /** State at 20 C and one atmosphere. */
  phase: 'solid' | 'liquid' | 'gas';
  /** No stable or long lived isotope found in nature in bulk. */
  synthetic: boolean;
  /** Solar photosphere abundance, log10 atoms per 10^12 H, or null if not listed here. */
  solarLogEps: number | null;
}

type Row = [number, string, string, number, number | null, number, number | null, number | null, 's' | 'p' | 'd' | 'f', string, 'solid' | 'liquid' | 'gas', boolean, number | null];

const ROWS: Row[] = [
  [1, "H", "Hydrogen", 1.008, 0.0708, 1, 1, null, "s", "nonmetal", "gas", false, 12.0],
  [2, "He", "Helium", 4.002602, 0.122, 1, 18, null, "s", "noble gas", "gas", false, 10.93],
  [3, "Li", "Lithium", 6.94, 0.534, 2, 1, null, "s", "alkali metal", "solid", false, null],
  [4, "Be", "Beryllium", 9.012183, 1.848, 2, 2, null, "s", "alkaline earth metal", "solid", false, null],
  [5, "B", "Boron", 10.81, 2.34, 2, 13, null, "p", "metalloid", "solid", false, null],
  [6, "C", "Carbon", 12.011, 2.2, 2, 14, null, "p", "nonmetal", "solid", false, 8.43],
  [7, "N", "Nitrogen", 14.007, 0.808, 2, 15, null, "p", "nonmetal", "gas", false, 7.83],
  [8, "O", "Oxygen", 15.999, 1.14, 2, 16, null, "p", "nonmetal", "gas", false, 8.69],
  [9, "F", "Fluorine", 18.998403, 1.5, 2, 17, null, "p", "halogen", "gas", false, null],
  [10, "Ne", "Neon", 20.1797, 1.207, 2, 18, null, "p", "noble gas", "gas", false, 7.93],
  [11, "Na", "Sodium", 22.989769, 0.971, 3, 1, null, "s", "alkali metal", "solid", false, 6.24],
  [12, "Mg", "Magnesium", 24.305, 1.738, 3, 2, null, "s", "alkaline earth metal", "solid", false, 7.6],
  [13, "Al", "Aluminum", 26.981538, 2.6989, 3, 13, null, "p", "post-transition metal", "solid", false, 6.45],
  [14, "Si", "Silicon", 28.085, 2.33, 3, 14, null, "p", "metalloid", "solid", false, 7.51],
  [15, "P", "Phosphorus", 30.973762, 1.82, 3, 15, null, "p", "nonmetal", "solid", false, 5.41],
  [16, "S", "Sulfur", 32.06, 2.07, 3, 16, null, "p", "nonmetal", "solid", false, 7.12],
  [17, "Cl", "Chlorine", 35.45, 1.56, 3, 17, null, "p", "halogen", "gas", false, 5.5],
  [18, "Ar", "Argon", 39.95, 1.4, 3, 18, null, "p", "noble gas", "gas", false, 6.4],
  [19, "K", "Potassium", 39.0983, 0.862, 4, 1, null, "s", "alkali metal", "solid", false, 5.03],
  [20, "Ca", "Calcium", 40.078, 1.55, 4, 2, null, "s", "alkaline earth metal", "solid", false, 6.34],
  [21, "Sc", "Scandium", 44.955907, 2.989, 4, 3, null, "d", "transition metal", "solid", false, null],
  [22, "Ti", "Titanium", 47.867, 4.54, 4, 4, null, "d", "transition metal", "solid", false, 4.95],
  [23, "V", "Vanadium", 50.9415, 6.11, 4, 5, null, "d", "transition metal", "solid", false, null],
  [24, "Cr", "Chromium", 51.9961, 7.19, 4, 6, null, "d", "transition metal", "solid", false, 5.64],
  [25, "Mn", "Manganese", 54.938043, 7.33, 4, 7, null, "d", "transition metal", "solid", false, 5.43],
  [26, "Fe", "Iron", 55.845, 7.874, 4, 8, null, "d", "transition metal", "solid", false, 7.5],
  [27, "Co", "Cobalt", 58.933194, 8.9, 4, 9, null, "d", "transition metal", "solid", false, 4.99],
  [28, "Ni", "Nickel", 58.6934, 8.902, 4, 10, null, "d", "transition metal", "solid", false, 6.22],
  [29, "Cu", "Copper", 63.546, 8.96, 4, 11, null, "d", "transition metal", "solid", false, null],
  [30, "Zn", "Zinc", 65.38, 7.133, 4, 12, null, "d", "transition metal", "solid", false, null],
  [31, "Ga", "Gallium", 69.723, 5.904, 4, 13, null, "p", "post-transition metal", "solid", false, null],
  [32, "Ge", "Germanium", 72.63, 5.323, 4, 14, null, "p", "metalloid", "solid", false, null],
  [33, "As", "Arsenic", 74.921595, 5.73, 4, 15, null, "p", "metalloid", "solid", false, null],
  [34, "Se", "Selenium", 78.971, 4.79, 4, 16, null, "p", "nonmetal", "solid", false, null],
  [35, "Br", "Bromine", 79.904, 3.12, 4, 17, null, "p", "halogen", "liquid", false, null],
  [36, "Kr", "Krypton", 83.798, 2.16, 4, 18, null, "p", "noble gas", "gas", false, null],
  [37, "Rb", "Rubidium", 85.4678, 1.532, 5, 1, null, "s", "alkali metal", "solid", false, null],
  [38, "Sr", "Strontium", 87.62, 2.54, 5, 2, null, "s", "alkaline earth metal", "solid", false, null],
  [39, "Y", "Yttrium", 88.905838, 4.469, 5, 3, null, "d", "transition metal", "solid", false, null],
  [40, "Zr", "Zirconium", 91.224, 6.506, 5, 4, null, "d", "transition metal", "solid", false, null],
  [41, "Nb", "Niobium", 92.90637, 8.57, 5, 5, null, "d", "transition metal", "solid", false, null],
  [42, "Mo", "Molybdenum", 95.95, 10.22, 5, 6, null, "d", "transition metal", "solid", false, null],
  [43, "Tc", "Technetium", 98.0, 11.5, 5, 7, null, "d", "transition metal", "solid", true, null],
  [44, "Ru", "Ruthenium", 101.07, 12.41, 5, 8, null, "d", "transition metal", "solid", false, null],
  [45, "Rh", "Rhodium", 102.90549, 12.41, 5, 9, null, "d", "transition metal", "solid", false, null],
  [46, "Pd", "Palladium", 106.42, 12.02, 5, 10, null, "d", "transition metal", "solid", false, null],
  [47, "Ag", "Silver", 107.8682, 10.5, 5, 11, null, "d", "transition metal", "solid", false, null],
  [48, "Cd", "Cadmium", 112.414, 8.65, 5, 12, null, "d", "transition metal", "solid", false, null],
  [49, "In", "Indium", 114.818, 7.31, 5, 13, null, "p", "post-transition metal", "solid", false, null],
  [50, "Sn", "Tin", 118.71, 7.31, 5, 14, null, "p", "post-transition metal", "solid", false, null],
  [51, "Sb", "Antimony", 121.76, 6.691, 5, 15, null, "p", "metalloid", "solid", false, null],
  [52, "Te", "Tellurium", 127.6, 6.24, 5, 16, null, "p", "metalloid", "solid", false, null],
  [53, "I", "Iodine", 126.90447, 4.93, 5, 17, null, "p", "halogen", "solid", false, null],
  [54, "Xe", "Xenon", 131.293, 3.52, 5, 18, null, "p", "noble gas", "gas", false, null],
  [55, "Cs", "Cesium", 132.905452, 1.873, 6, 1, null, "s", "alkali metal", "solid", false, null],
  [56, "Ba", "Barium", 137.327, 3.5, 6, 2, null, "s", "alkaline earth metal", "solid", false, null],
  [57, "La", "Lanthanum", 138.90547, 6.145, 6, null, 0, "f", "lanthanide", "solid", false, null],
  [58, "Ce", "Cerium", 140.116, 6.77, 6, null, 1, "f", "lanthanide", "solid", false, null],
  [59, "Pr", "Praseodymium", 140.90766, 6.773, 6, null, 2, "f", "lanthanide", "solid", false, null],
  [60, "Nd", "Neodymium", 144.242, 7.008, 6, null, 3, "f", "lanthanide", "solid", false, null],
  [61, "Pm", "Promethium", 145.0, 7.264, 6, null, 4, "f", "lanthanide", "solid", true, null],
  [62, "Sm", "Samarium", 150.36, 7.52, 6, null, 5, "f", "lanthanide", "solid", false, null],
  [63, "Eu", "Europium", 151.964, 5.244, 6, null, 6, "f", "lanthanide", "solid", false, null],
  [64, "Gd", "Gadolinium", 157.25, 7.901, 6, null, 7, "f", "lanthanide", "solid", false, null],
  [65, "Tb", "Terbium", 158.925354, 8.23, 6, null, 8, "f", "lanthanide", "solid", false, null],
  [66, "Dy", "Dysprosium", 162.5, 8.551, 6, null, 9, "f", "lanthanide", "solid", false, null],
  [67, "Ho", "Holmium", 164.930329, 8.795, 6, null, 10, "f", "lanthanide", "solid", false, null],
  [68, "Er", "Erbium", 167.259, 9.066, 6, null, 11, "f", "lanthanide", "solid", false, null],
  [69, "Tm", "Thulium", 168.934219, 9.321, 6, null, 12, "f", "lanthanide", "solid", false, null],
  [70, "Yb", "Ytterbium", 173.045, 6.966, 6, null, 13, "f", "lanthanide", "solid", false, null],
  [71, "Lu", "Lutetium", 174.9668, 9.841, 6, null, 14, "f", "lanthanide", "solid", false, null],
  [72, "Hf", "Hafnium", 178.486, 13.31, 6, 4, null, "d", "transition metal", "solid", false, null],
  [73, "Ta", "Tantalum", 180.94788, 16.654, 6, 5, null, "d", "transition metal", "solid", false, null],
  [74, "W", "Tungsten", 183.84, 19.3, 6, 6, null, "d", "transition metal", "solid", false, null],
  [75, "Re", "Rhenium", 186.207, 21.02, 6, 7, null, "d", "transition metal", "solid", false, null],
  [76, "Os", "Osmium", 190.23, 22.57, 6, 8, null, "d", "transition metal", "solid", false, null],
  [77, "Ir", "Iridium", 192.217, 22.42, 6, 9, null, "d", "transition metal", "solid", false, null],
  [78, "Pt", "Platinum", 195.084, 21.45, 6, 10, null, "d", "transition metal", "solid", false, null],
  [79, "Au", "Gold", 196.96657, 19.3, 6, 11, null, "d", "transition metal", "solid", false, null],
  [80, "Hg", "Mercury", 200.592, 13.546, 6, 12, null, "d", "transition metal", "liquid", false, null],
  [81, "Tl", "Thallium", 204.38, 11.85, 6, 13, null, "p", "post-transition metal", "solid", false, null],
  [82, "Pb", "Lead", 207.2, 11.35, 6, 14, null, "p", "post-transition metal", "solid", false, null],
  [83, "Bi", "Bismuth", 208.9804, 9.747, 6, 15, null, "p", "post-transition metal", "solid", false, null],
  [84, "Po", "Polonium", 209.0, 9.32, 6, 16, null, "p", "post-transition metal", "solid", false, null],
  [85, "At", "Astatine", 210.0, null, 6, 17, null, "p", "halogen", "solid", false, null],
  [86, "Rn", "Radon", 222.0, null, 6, 18, null, "p", "noble gas", "gas", false, null],
  [87, "Fr", "Francium", 223.0, null, 7, 1, null, "s", "alkali metal", "solid", false, null],
  [88, "Ra", "Radium", 226.0, null, 7, 2, null, "s", "alkaline earth metal", "solid", false, null],
  [89, "Ac", "Actinium", 227.0, null, 7, null, 0, "f", "actinide", "solid", false, null],
  [90, "Th", "Thorium", 232.0377, 11.72, 7, null, 1, "f", "actinide", "solid", false, null],
  [91, "Pa", "Protactinium", 231.03588, 15.37, 7, null, 2, "f", "actinide", "solid", false, null],
  [92, "U", "Uranium", 238.02891, 18.95, 7, null, 3, "f", "actinide", "solid", false, null],
  [93, "Np", "Neptunium", 237.0, 20.25, 7, null, 4, "f", "actinide", "solid", true, null],
  [94, "Pu", "Plutonium", 244.0, 19.84, 7, null, 5, "f", "actinide", "solid", true, null],
  [95, "Am", "Americium", 243.0, 13.67, 7, null, 6, "f", "actinide", "solid", true, null],
  [96, "Cm", "Curium", 247.0, 13.51, 7, null, 7, "f", "actinide", "solid", true, null],
  [97, "Bk", "Berkelium", 247.0, 14, 7, null, 8, "f", "actinide", "solid", true, null],
  [98, "Cf", "Californium", 251.0, null, 7, null, 9, "f", "actinide", "solid", true, null],
  [99, "Es", "Einsteinium", 252.0, null, 7, null, 10, "f", "actinide", "solid", true, null],
  [100, "Fm", "Fermium", 257.0, null, 7, null, 11, "f", "actinide", "solid", true, null],
  [101, "Md", "Mendelevium", 258.0, null, 7, null, 12, "f", "actinide", "solid", true, null],
  [102, "No", "Nobelium", 259.0, null, 7, null, 13, "f", "actinide", "solid", true, null],
  [103, "Lr", "Lawrencium", 262.0, null, 7, null, 14, "f", "actinide", "solid", true, null],
  [104, "Rf", "Rutherfordium", 261.0, null, 7, 4, null, "d", "transition metal", "solid", true, null],
  [105, "Db", "Dubnium", 262.0, null, 7, 5, null, "d", "transition metal", "solid", true, null],
  [106, "Sg", "Seaborgium", 266.0, null, 7, 6, null, "d", "transition metal", "solid", true, null],
  [107, "Bh", "Bohrium", 264.0, null, 7, 7, null, "d", "transition metal", "solid", true, null],
  [108, "Hs", "Hassium", 277.0, null, 7, 8, null, "d", "transition metal", "solid", true, null],
  [109, "Mt", "Meitnerium", 268.0, null, 7, 9, null, "d", "transition metal", "solid", true, null],
  [110, "Ds", "Darmstadtium", 281.0, null, 7, 10, null, "d", "transition metal", "solid", true, null],
  [111, "Rg", "Roentgenium", 272.0, null, 7, 11, null, "d", "transition metal", "solid", true, null],
  [112, "Cn", "Copernicium", 285.0, null, 7, 12, null, "d", "transition metal", "solid", true, null],
  [113, "Nh", "Nihonium", 286.0, null, 7, 13, null, "p", "post-transition metal", "solid", true, null],
  [114, "Fl", "Flerovium", 289.0, null, 7, 14, null, "p", "post-transition metal", "solid", true, null],
  [115, "Mc", "Moscovium", 289.0, null, 7, 15, null, "p", "post-transition metal", "solid", true, null],
  [116, "Lv", "Livermorium", 293.0, null, 7, 16, null, "p", "post-transition metal", "solid", true, null],
  [117, "Ts", "Tennessine", 294.0, null, 7, 17, null, "p", "halogen", "solid", true, null],
  [118, "Og", "Oganesson", 294.0, null, 7, 18, null, "p", "noble gas", "solid", true, null],
];

export const ELEMENTS: Element[] = ROWS.map(([z, symbol, name, mass, density, period, group, fColumn, block, category, phase, synthetic, solarLogEps]) => ({
  z, symbol, name, mass, density, period, group, fColumn, block, category, phase, synthetic, solarLogEps,
}));

export const BY_SYMBOL: Record<string, Element> = Object.fromEntries(ELEMENTS.map((e) => [e.symbol, e]));

/** Molar mass of a formula given as element counts, g/mol. */
export function formulaMass(formula: Record<string, number>): number {
  let sum = 0;
  for (const [s, n] of Object.entries(formula)) sum += BY_SYMBOL[s].mass * n;
  return sum;
}
