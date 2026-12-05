// What a school's campus looks like, as plain data. The 3D builders read only this, so the
// Facilities screen and the broadcast draw the same buildings from the same facts.

/** One part of the football stadium around the field. */
export type StandZone = 'south' | 'north' | 'east' | 'west';

export type ZoneState = {
  /** Upper deck levels above the lower bowl, 0–2: a second level makes the deck taller. */
  upper: number;
  /** Suites on a sideline, club seats on an end, 0–2 levels of glass. */
  premium: number;
  /** A deck or premium level is going up here: the zone is a construction site. */
  building?: boolean;
  /** Seats in this part of the lower bowl are closed while work goes on above them. */
  closed?: boolean;
  /** A one-season job (a renovation or a student section): scaffolding and a work yard. */
  work?: boolean;
  /** Seasons since this part was built or renovated: old seats fade. */
  age?: number;
};

export type CampusSpec = {
  school: {
    name: string;
    abbr: string;
    nickname: string;
    primary: string;
    secondary: string;
    /** The school's logo as an image URL (data URL in universe files). */
    logo: string;
  };
  /** The football stadium; null for a school that plays no football. */
  stadium: null | {
    /** Rows in the lower bowl, all the way around. */
    lowerRows: number;
    zones: Record<StandZone, ZoneState>;
    /** The end that holds the student section, if one is built, and its size (1 or 2). */
    students: StandZone | null;
    section?: number;
    /** Share of the seats filled with fans, 0–1. */
    crowd?: number;
    /** Video board level 0–3 (0 = none); it stands on the west end. */
    videoBoard: number;
    /** Concourse level 1–3: more gates and a wider plaza. */
    concourse: number;
    /** Recruit lounge level 0–3: a glass pavilion on the plaza. */
    lounge: number;
    /** Press box on the south side. */
    pressBox: boolean;
  };
  arena: {
    lowerRows: number;
    /** Each part's upper deck (0–2 levels of nine rows) and suites or club seats (0–2). */
    zones: Record<StandZone, ZoneState>;
    /** The end that holds the student section, if one is built, and its size (1 or 2). */
    students: StandZone | null;
    section?: number;
    /** A build is going up: part of the bowl is closed off. */
    building: StandZone | null;
    /** Share of the seats filled with fans, 0–1. */
    crowd?: number;
    /** Center-hung board level 0–3. */
    videoBoard: number;
    /** Concourse and recruit lounge levels: the entrance pavilion grows with them. */
    concourse: number;
    lounge: number;
  };
  /** Levels 0–3 of the other buildings; 0 = not built. */
  training: number;
  strength: number;
  practice: number;
  academic: number;
};
