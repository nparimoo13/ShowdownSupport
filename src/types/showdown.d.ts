/**
 * Minimal type declarations for the parts of the Pokemon Showdown client
 * we read from the MAIN-world bridge. The real client has far more, but
 * we only stub what we touch so we get autocomplete and a few guardrails.
 */

declare global {
  // Classic (Backbone) client globals
  interface Window {
    app?: ShowdownClassicApp;
    PS?: ShowdownPreactApp;
    Dex?: ShowdownDex;
  }
}

export interface ShowdownClassicApp {
  rooms: Record<string, ShowdownRoom | undefined>;
  curRoom?: ShowdownRoom;
  receive?: (data: string) => void;
}

export interface ShowdownPreactApp {
  rooms: Record<string, ShowdownRoom | undefined>;
  room?: ShowdownRoom;
}

export interface ShowdownRoom {
  id: string;
  type?: string;
  battle?: ShowdownBattle;
  request?: ShowdownRequest | null;
  side?: ShowdownRequestSide | null;
  /** Some rooms expose a subscription hook */
  subscribe?: (cb: (state: unknown) => void) => void;
}

export interface ShowdownBattle {
  id?: string;
  turn: number;
  gen: number;
  tier?: string;
  ended: boolean;
  weather?: string;
  pseudoWeather?: Array<[string, number, number]>;
  mySide?: ShowdownSide;
  nearSide?: ShowdownSide;
  farSide?: ShowdownSide;
  p1: ShowdownSide;
  p2: ShowdownSide;
  myPokemon?: ShowdownServerPokemon[] | null;
  subscribe?: (cb: (state: unknown) => void) => void;
  stepQueue?: string[];
}

export interface ShowdownSide {
  n: 0 | 1 | 2 | 3;
  sideid: 'p1' | 'p2' | 'p3' | 'p4';
  name: string;
  active: Array<ShowdownPokemon | null>;
  pokemon: ShowdownPokemon[];
  sideConditions: Record<string, unknown>;
  totalPokemon: number;
  foe?: ShowdownSide;
}

export interface ShowdownPokemon {
  ident: string;
  details: string;
  species: string;
  speciesForme?: string;
  /** "100/100", "50/100 par", "0 fnt" */
  condition: string;
  hp: number;
  maxhp: number;
  status: string;
  fainted: boolean;
  level: number;
  gender: 'M' | 'F' | 'N' | '';
  boosts: Record<string, number>;
  types?: string[];
  moveTrack?: Array<[string, number]>;
  ability?: string;
  baseAbility?: string;
  item?: string;
  itemEffect?: string;
  prevItem?: string;
  teraType?: string;
  terastallized?: string | boolean;
  side: ShowdownSide;
}

export interface ShowdownServerPokemon {
  ident: string;
  details: string;
  condition: string;
  active?: boolean;
  stats: {
    atk: number;
    def: number;
    spa: number;
    spd: number;
    spe: number;
  };
  moves: string[];
  baseAbility: string;
  ability?: string;
  item: string;
  pokeball: string;
  teraType?: string;
  terastallized?: string;
  commanding?: boolean;
  reviving?: boolean;
}

export interface ShowdownRequest {
  requestType?: 'move' | 'switch' | 'team' | 'wait';
  active?: ShowdownRequestActive[];
  side: ShowdownRequestSide;
  forceSwitch?: boolean[];
  teamPreview?: boolean;
  wait?: boolean;
  rqid?: number;
  noCancel?: boolean;
}

export interface ShowdownRequestActive {
  moves: Array<{
    id: string;
    move: string;
    pp: number;
    maxpp: number;
    target: string;
    disabled: boolean;
  }>;
  canTerastallize?: string;
  canMegaEvo?: boolean;
  canDynamax?: boolean;
  trapped?: boolean;
  maybeTrapped?: boolean;
}

export interface ShowdownRequestSide {
  id: 'p1' | 'p2' | 'p3' | 'p4';
  name: string;
  pokemon: ShowdownServerPokemon[];
}

export interface ShowdownDex {
  species: {
    get(name: string): { id: string; name: string; types: string[]; baseStats: Record<string, number> };
  };
  moves: {
    get(name: string): { id: string; name: string; type: string; category: string; basePower: number };
  };
  items: {
    get(name: string): { id: string; name: string };
  };
}

export {};
