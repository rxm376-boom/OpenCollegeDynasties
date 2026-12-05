// Fictional names for basketball players and coaches. US names come from the football pools; the
// international pools are here. Every pool is common given names and surnames in each place, so a
// generated name is never a real player's on purpose.
import { FIRST_NAME_WEIGHTS, LAST_NAME_WEIGHTS } from '../names';

/** Common given names and surnames by country, for international players. */
const INTL: Record<string, { first: string[]; last: string[] }> = {
  Canada: {
    first: ['Liam', 'Noah', 'Ethan', 'Owen', 'Lucas', 'Benjamin', 'Nathan', 'Jordan', 'Kyle'],
    last: [
      'Tremblay',
      'Gagnon',
      'Roy',
      'MacDonald',
      'Campbell',
      'Wilson',
      'Fraser',
      'Bouchard',
      'Leblanc',
      'Morin',
    ],
  },
  Australia: {
    first: ['Jack', 'Lachlan', 'Mitchell', 'Josh', 'Liam', 'Cooper', 'Riley', 'Hamish'],
    last: [
      'Smith',
      'Kelly',
      'Ryan',
      'Murphy',
      'Harris',
      'Nguyen',
      'Walsh',
      'Clarke',
      'Byrne',
      'Doyle',
    ],
  },
  France: {
    first: ['Hugo', 'Lucas', 'Théo', 'Mathis', 'Nolan', 'Yanis', 'Enzo', 'Rayan'],
    last: [
      'Martin',
      'Bernard',
      'Dubois',
      'Laurent',
      'Moreau',
      'Lefebvre',
      'Fofana',
      'Diallo',
      'Traoré',
      'Petit',
    ],
  },
  Germany: {
    first: ['Lukas', 'Jonas', 'Leon', 'Finn', 'Niklas', 'Jan', 'Moritz', 'Tim'],
    last: [
      'Müller',
      'Schmidt',
      'Schneider',
      'Fischer',
      'Weber',
      'Wagner',
      'Becker',
      'Hoffmann',
      'Koch',
      'Richter',
    ],
  },
  Serbia: {
    first: ['Nikola', 'Stefan', 'Luka', 'Marko', 'Filip', 'Uroš', 'Aleksa', 'Vuk'],
    last: [
      'Jovanović',
      'Petrović',
      'Nikolić',
      'Marković',
      'Đorđević',
      'Stojanović',
      'Ilić',
      'Pavlović',
      'Simić',
      'Lazić',
    ],
  },
  Nigeria: {
    first: ['Chinedu', 'Emeka', 'Tobi', 'Ifeanyi', 'Oluwaseun', 'Chukwuemeka', 'Femi', 'Kelechi'],
    last: [
      'Okafor',
      'Okeke',
      'Adeyemi',
      'Eze',
      'Nwosu',
      'Obi',
      'Okonkwo',
      'Ogunleye',
      'Bello',
      'Afolabi',
    ],
  },
  Senegal: {
    first: ['Mamadou', 'Moussa', 'Cheikh', 'Ousmane', 'Ibrahima', 'Abdou', 'Babacar', 'Pape'],
    last: ['Diop', 'Ndiaye', 'Fall', 'Sow', 'Gueye', 'Sarr', 'Diouf', 'Faye', 'Mbaye', 'Cissé'],
  },
  Lithuania: {
    first: ['Lukas', 'Matas', 'Jonas', 'Domantas', 'Mantas', 'Rokas', 'Tadas', 'Kristupas'],
    last: [
      'Kazlauskas',
      'Petrauskas',
      'Jankauskas',
      'Stankevičius',
      'Vasiliauskas',
      'Žukauskas',
      'Butkus',
      'Paulauskas',
    ],
  },
  Spain: {
    first: ['Pablo', 'Álvaro', 'Hugo', 'Javier', 'Sergio', 'Adrián', 'Marc', 'Iker'],
    last: [
      'García',
      'Fernández',
      'González',
      'Rodríguez',
      'López',
      'Martínez',
      'Sánchez',
      'Pérez',
      'Gómez',
      'Navarro',
    ],
  },
  'Great Britain': {
    first: ['Oliver', 'Harry', 'George', 'Jack', 'Charlie', 'Alfie', 'Callum', 'Kieran'],
    last: [
      'Smith',
      'Jones',
      'Taylor',
      'Brown',
      'Evans',
      'Thomas',
      'Roberts',
      'Walker',
      'Wright',
      'Okoye',
    ],
  },
  Latvia: {
    first: ['Kristaps', 'Rihards', 'Artūrs', 'Dāvis', 'Mārtiņš', 'Roberts', 'Edgars', 'Jānis'],
    last: ['Bērziņš', 'Kalniņš', 'Ozoliņš', 'Liepiņš', 'Krūmiņš', 'Vītols', 'Zariņš', 'Balodis'],
  },
  Italy: {
    first: ['Lorenzo', 'Matteo', 'Alessandro', 'Leonardo', 'Francesco', 'Andrea', 'Riccardo'],
    last: [
      'Rossi',
      'Russo',
      'Ferrari',
      'Esposito',
      'Bianchi',
      'Romano',
      'Colombo',
      'Ricci',
      'Marino',
    ],
  },
  Netherlands: {
    first: ['Daan', 'Sem', 'Lars', 'Thijs', 'Bram', 'Ruben', 'Jesse', 'Milan'],
    last: [
      'de Jong',
      'Jansen',
      'de Vries',
      'van Dijk',
      'Bakker',
      'Visser',
      'Smit',
      'Meijer',
      'Mulder',
    ],
  },
  Mali: {
    first: ['Mamadou', 'Sekou', 'Boubacar', 'Adama', 'Souleymane', 'Modibo', 'Bakary'],
    last: [
      'Traoré',
      'Coulibaly',
      'Keita',
      'Diarra',
      'Koné',
      'Sangaré',
      'Touré',
      'Dembélé',
      'Sidibé',
    ],
  },
  Cameroon: {
    first: ['Joël', 'Christian', 'Franck', 'Yvan', 'Steve', 'Landry', 'Hervé'],
    last: ['Mbappé', 'Nkemelu', 'Ngando', 'Eto', 'Tchakounté', 'Fotso', 'Kamga', 'Mbia', 'Ndongo'],
  },
  Brazil: {
    first: ['Lucas', 'Gabriel', 'Matheus', 'Rafael', 'Guilherme', 'Felipe', 'Bruno'],
    last: [
      'Silva',
      'Santos',
      'Oliveira',
      'Souza',
      'Lima',
      'Pereira',
      'Costa',
      'Ferreira',
      'Almeida',
    ],
  },
  'New Zealand': {
    first: ['Liam', 'Tama', 'Finn', 'Tyler', 'Mason', 'Ezra', 'Wiremu'],
    last: [
      'Smith',
      'Wilson',
      'Ngata',
      'Walker',
      'Te Rangi',
      'Brown',
      'Taylor',
      'Parata',
      'Thompson',
    ],
  },
  Croatia: {
    first: ['Luka', 'Ivan', 'Marko', 'Josip', 'Ante', 'Matej', 'Toni'],
    last: [
      'Horvat',
      'Kovačević',
      'Babić',
      'Marić',
      'Jurić',
      'Novak',
      'Knežević',
      'Vuković',
      'Perić',
    ],
  },
  Finland: {
    first: ['Eetu', 'Joona', 'Aleksi', 'Onni', 'Elias', 'Leevi', 'Veeti'],
    last: [
      'Korhonen',
      'Virtanen',
      'Mäkinen',
      'Nieminen',
      'Hämäläinen',
      'Laine',
      'Heikkinen',
      'Koskinen',
    ],
  },
  Sweden: {
    first: ['William', 'Hugo', 'Elias', 'Oscar', 'Viktor', 'Filip', 'Albin'],
    last: [
      'Andersson',
      'Johansson',
      'Karlsson',
      'Nilsson',
      'Eriksson',
      'Larsson',
      'Olsson',
      'Persson',
    ],
  },
};
export const INTL_COUNTRIES = Object.keys(INTL);

function picker(pool: [string, number][]) {
  const total = pool.reduce((n, [, w]) => n + w, 0);
  return (r: () => number) => {
    let x = r() * total;
    for (const [name, w] of pool) if ((x -= w) < 0) return name;
    return pool[pool.length - 1][0];
  };
}
const first = picker(FIRST_NAME_WEIGHTS),
  last = picker(LAST_NAME_WEIGHTS);
const pick = <T>(list: T[], r: () => number) => list[Math.floor(r() * list.length)];

/** A player's name, from a country's pool when the player is international. */
export function hoopsName(r: () => number, country?: string) {
  const intl = country && INTL[country];
  if (intl) return pick(intl.first, r) + ' ' + pick(intl.last, r);
  return first(r) + ' ' + last(r);
}
