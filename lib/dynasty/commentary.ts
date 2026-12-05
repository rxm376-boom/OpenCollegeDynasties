// Broadcast commentary. A two-person booth (play-by-play and a color analyst) reads the play log
// and picks situation-aware lines: down and distance, score and lead changes, comebacks, rivalries,
// rankings, records, player milestones and big plays, with no line repeated while alternatives
// remain. The lines are shown as captions. See docs/COMMENTARY.md.
import type { PlayEvent } from './football';

export type Speaker = 'pbp' | 'color';
export type SlotType =
  | 'school'
  | 'name'
  | 'last'
  | 'num'
  | 'yards'
  | 'dd'
  | 'score'
  | 'spot'
  | 'rank'
  | 'record'
  | 'ordinal'
  | 'trophy';
export type BoothLine = { id: string; speaker: Speaker; text: string };
export type BoothPhase =
  | 'intro'
  | 'presnap'
  | 'snap'
  | 'whistle'
  | 'replay'
  | 'card'
  | 'outro'
  | 'final';
export type BoothCall = { index: number; lines: BoothLine[]; mood: 'calm' | 'up' | 'big' };
export type BoothContext = {
  ranks?: Record<string, number>;
  records?: Record<string, [number, number]>;
  rivalry?: boolean;
  /** Rivalry series going in: trophy, who holds it, a streak of two or more, intensity. */
  series?: {
    trophy: string;
    holder?: string;
    streak?: [string, number];
    intensity: number;
    renewed?: boolean;
  };
  /** The home school's tradition shown before kickoff (a key from rivalry-catalog.ts). */
  tradition?: string;
  playoff?: boolean;
  neutral?: boolean;
  week?: number;
};
export type BoothNames = Record<string, { name: string; position: string; school: string }>;

// ---------------------------------------------------------------------------------------------
// Slot values

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const DOWN_TEXT = ['', '1st', '2nd', '3rd', '4th'];
export const DD_MAX = 25;

type Value = { text: string };
const value = (type: SlotType, raw: string | number | [number, number]): Value => {
  switch (type) {
    case 'yards': {
      const n = Number(raw);
      return { text: n + (n === 1 ? ' yard' : ' yards') };
    }
    case 'dd': {
      const [down, dist] = raw as [number, number];
      return {
        text: DOWN_TEXT[down] + ' & ' + (dist <= 0 ? 'Goal' : dist > DD_MAX ? 'long' : dist),
      };
    }
    case 'score': {
      const [a, b] = raw as [number, number];
      return { text: a + '–' + b };
    }
    case 'spot': {
      const n = Number(raw);
      return { text: n === 50 ? 'midfield' : n < 50 ? 'their own ' + n : 'the ' + (100 - n) };
    }
    case 'rank':
      return { text: 'No. ' + raw };
    case 'record': {
      const [w, l] = raw as [number, number];
      return { text: w + '-' + l };
    }
    case 'ordinal':
      return { text: ORDINALS[Number(raw)] };
    default:
      return { text: String(raw) };
  }
};

const SLOT_TYPES: Record<string, SlotType> = {
  off: 'school',
  def: 'school',
  home: 'school',
  away: 'school',
  team: 'school',
  leader: 'school',
  trailer: 'school',
  winner: 'school',
  loser: 'school',
  kicking: 'school',
  receiving: 'school',
  yds: 'yards',
  dd: 'dd',
  score: 'score',
  spot: 'spot',
  rank: 'rank',
  rec: 'record',
  ord: 'ordinal',
  num: 'num',
  trophy: 'trophy',
};
const PEOPLE = [
  'rusher',
  'passer',
  'receiver',
  'tackler',
  'sacker',
  'picker',
  'returner',
  'kicker',
  'punter',
  'recoverer',
  'star',
];
export function slotType(name: string): SlotType {
  if (SLOT_TYPES[name]) return SLOT_TYPES[name];
  if (name.endsWith('Full') && PEOPLE.includes(name.slice(0, -4))) return 'name';
  if (PEOPLE.includes(name)) return 'last';
  throw Error('Unknown commentary slot: ' + name);
}
// ---------------------------------------------------------------------------------------------
// Line templates. `{slot}` names map to slot types above; text between slots is a fixed phrase.

export type Template = { id: string; topic: string; speaker: Speaker; text: string };
export const TEMPLATES: Template[] = [];
function add(topic: string, speaker: Speaker, ...texts: string[]) {
  texts.forEach((text, i) => TEMPLATES.push({ id: topic + '#' + i, topic, speaker, text }));
}
const P: Speaker = 'pbp',
  C: Speaker = 'color';

// Pregame
add(
  'intro.open',
  P,
  'Hello everyone, and welcome in. {away} at {home}.',
  'Good afternoon, and welcome to college football. {away} visits {home}.',
  'What a day for football. {away} and {home} are set to kick off.',
  "Welcome in, everybody. It's {away} taking on {home}.",
);
add(
  'intro.neutral',
  P,
  'Welcome to a neutral-site showdown. {away} and {home}.',
  'Hello from a neutral field, where {away} meets {home}.',
);
add(
  'intro.playoff',
  P,
  'Welcome to the National Playoff. {away} against {home}, and the winner moves on.',
  "It's playoff football! {away} and {home}, win or go home.",
);
add(
  'intro.ranked',
  P,
  '{rank} {team} is in action today.',
  'A ranked team in this one. {rank} {team}.',
);
add('intro.record', P, '{team} comes in at {rec}.', '{team} enters at {rec}.');
add(
  'intro.rivalry',
  C,
  'This is a rivalry game, and you can throw the records out.',
  'These two do not like each other. Rivalry games are different.',
  "It's rivalry week. Bragging rights for a whole year are on the line.",
);
add(
  'intro.trophy',
  C,
  'They are playing for {trophy} today.',
  'There is hardware on the line. The winner takes home {trophy}.',
  'Both of these teams want {trophy} in their building.',
);
add('intro.holder', P, '{team} has {trophy} coming in.', 'Right now {trophy} belongs to {team}.');
add(
  'intro.streak',
  P,
  '{team} has won {num} straight in this series.',
  'That is {num} in a row for {team} against this opponent.',
);
add(
  'intro.heated',
  C,
  'This rivalry has never been hotter. The last few of these have been classics.',
  'I can not remember this rivalry meaning more than it does right now.',
);
add(
  'intro.renewed',
  C,
  'These two have not played in a few years. It is good to have this one back.',
  'A rivalry renewed today, and both fan bases have been waiting for it.',
);
add(
  'tradition.band-march',
  C,
  'The band marched through campus this morning, and the whole town followed.',
);
add(
  'tradition.night-lights',
  C,
  'They turned the lights out before kickoff, and this place lit right back up.',
);
add('tradition.tailgate-row', C, 'Tailgate row has been going since sunrise. This crowd is ready.');
add(
  'tradition.student-card',
  C,
  'Watch the student section in the fourth quarter. They have a card stunt planned.',
);
add(
  'tradition.homecoming-parade',
  C,
  'Homecoming parade last night, and the whole town is here today.',
);
add(
  'tradition.fight-song',
  C,
  'Win this one and you will hear the fight song sing-along. Nobody leaves early for that.',
);
add(
  'tradition.alumni-weekend',
  C,
  'Alumni weekend here. A lot of former players are back on the sideline today.',
);
add(
  'tradition.senior-walk',
  C,
  'The seniors made their walk through the fans before the game. That never gets old.',
);
add(
  'tradition.legacy-weekend',
  C,
  'Legacy weekend on campus, so there are some big recruits in the stands today.',
);
add(
  'tradition.walk-of-champions',
  C,
  'They walked in past the stones for every title team. That is a lot of history.',
);
add(
  'tradition.rivalry-bonfire',
  C,
  'The students lit the rivalry bonfire this week. You could see it for miles.',
);
add(
  'tradition.trophy-parade',
  C,
  'Whoever wins this one gets the trophy parade through town. That is real motivation.',
);
add(
  'intro.color',
  C,
  'I think this game will be won up front, in the trenches.',
  'Turnovers are going to decide this one. Protect the football.',
  'Whoever runs the ball better is going to win this game.',
  "Watch the third downs today. That's where this game will turn.",
  'Field position matters. Special teams could swing it.',
);

// Kickoffs
add(
  'kick.touchback',
  P,
  'Touchback. {receiving} will start at the 25.',
  "Kicked through the end zone. It's a touchback.",
  'No return. Touchback, and {receiving} takes over at the 25.',
  'Deep kick, into the end zone. Touchback.',
  "Booming kick, and it's a touchback.",
  'Touchback. {receiving} gets it at the 25.',
);
add(
  'kick.return',
  P,
  '{returner} brings it out to {spot}.',
  '{returner} returns it {yds}.',
  'Fielded by {returner}, and he gets out to {spot}.',
  'Kick fielded by {returner}, brought back {yds}.',
);
add(
  'kick.long',
  P,
  '{returner} finds a seam! He gets out to {spot}!',
  'Big return by {returner}! {yds} on the runback!',
  "{returner} breaks one tackle, then another, and he's out to {spot}!",
);
add(
  'kick.td',
  P,
  '{returner} takes it all the way! Kickoff return touchdown, {receiving}!',
  "He's gone! {returner}, {yds}, touchdown!",
  'Nobody touches him! {returner} with a kickoff return for a touchdown!',
);
add(
  'onside.kept',
  P,
  'Onside kick... and {kicking} recovers! What a gamble!',
  '{kicking} goes onside, and they get it back!',
);
add(
  'onside.lost',
  P,
  'Onside kick, recovered by {receiving}.',
  '{kicking} tries the onside kick, but {receiving} is ready for it.',
);

// Runs
add(
  'run.loss',
  P,
  '{rusher} is dropped for a loss of {yds}.',
  '{tackler} meets {rusher} in the backfield. Loss of {yds}.',
  'Nowhere to go for {rusher}. A loss of {yds}.',
);
add(
  'run.none',
  P,
  '{rusher} is stuffed at the line.',
  'No gain on the carry by {rusher}.',
  '{tackler} fills the hole and stops {rusher} for nothing.',
);
add(
  'run.short',
  P,
  '{rusher} picks up {yds}.',
  '{rusher} up the middle for {yds}.',
  '{rusher} grinds out {yds}.',
  'Handoff to {rusher}, a gain of {yds}.',
  '{rusher} for {yds}, brought down by {tackler}.',
  '{rusher} pushes ahead for {yds}.',
  '{rusher} takes the handoff and gets {yds}.',
  'Short gain. {rusher} for {yds}.',
);
add(
  'run.medium',
  P,
  '{rusher} finds room for {yds}.',
  'Nice run by {rusher}, {yds}.',
  '{rusher} bounces outside and picks up {yds}.',
  '{rusher} cuts back and gains {yds}.',
  'Good blocking up front. {rusher} for {yds}.',
  '{rusher} slips through for {yds}.',
);
add(
  'run.first',
  P,
  '{rusher} for {yds} and a first down.',
  '{rusher} moves the chains.',
  '{rusher} picks up the first down.',
  'Carry by {rusher}, and that will be a first down.',
  '{rusher} gets enough. First down.',
  '{rusher} churns forward and moves the sticks.',
);
add(
  'run.big',
  P,
  '{rusher} breaks into the open! A gain of {yds}!',
  "{rusher} breaks a tackle and he's off! {yds} on the play!",
  'Huge run by {rusher}! {yds}!',
  '{rusher} hits the hole and is into the secondary! {yds}!',
);
add(
  'run.td',
  P,
  '{rusher} punches it in! Touchdown, {off}!',
  'Touchdown, {off}! {rusher} on the carry.',
  '{rusher} dives across the goal line! Touchdown!',
  '{rusher} into the end zone! Touchdown!',
);
add(
  'run.td.long',
  P,
  '{rusher} is gone! {yds}, touchdown!',
  "Nobody's catching {rusher}! Touchdown, {off}!",
  "{rusher} breaks free! He's at the 30, the 20, the 10, touchdown!",
);
add(
  'scramble.gain',
  P,
  '{passer} escapes the pocket and scrambles for {yds}.',
  'Flushed out, {passer} takes off for {yds}.',
  '{passer} tucks it and runs. A gain of {yds}.',
);
add(
  'scramble.none',
  P,
  '{passer} tries to escape, but he is brought down at the line.',
  '{passer} scrambles but has nowhere to go.',
);
add(
  'scramble.td',
  P,
  '{passer} keeps it himself and scores! Touchdown, {off}!',
  '{passer} takes off, and nobody can catch him! Touchdown!',
);
add(
  'sack',
  P,
  '{sacker} sacks {passer}! A loss of {yds}.',
  '{passer} is buried by {sacker}.',
  'Sacked! {sacker} gets home.',
  'The pressure gets there. {sacker} brings down {passer}.',
  '{sacker} beats his man and drops {passer} for a loss of {yds}.',
);

// Passes
add(
  'pass.short',
  P,
  '{passer} hits {receiver} for {yds}.',
  '{passer} dumps it off to {receiver}. {yds}.',
  'Quick throw to {receiver}, good for {yds}.',
  '{receiver} hauls it in for {yds}.',
  '{passer} finds {receiver} underneath for {yds}.',
  'Completed to {receiver} for {yds}.',
  '{passer} with a quick strike to {receiver}. {yds}.',
  '{receiver} catches it and is brought down after {yds}.',
);
add(
  'pass.first',
  P,
  '{passer} finds {receiver} for {yds} and a first down.',
  '{receiver} makes the catch, and that is a first down.',
  'Complete to {receiver}, and he moves the chains.',
  '{passer} to {receiver}. First down.',
  "{receiver} with the grab, and that's a first down.",
  '{passer} delivers to {receiver}, and the chains move.',
);
add(
  'pass.big',
  P,
  '{passer} goes deep... caught by {receiver}! {yds}!',
  'What a throw by {passer}! {receiver} for {yds}!',
  '{receiver} gets behind the defense! {yds} on the catch!',
  '{passer} lets it fly, and {receiver} brings it down! A gain of {yds}!',
);
add(
  'pass.loss',
  P,
  '{receiver} makes the catch but is dropped for a loss.',
  'Screen to {receiver}, but {tackler} sniffs it out.',
  'Caught by {receiver}, no gain on the play.',
);
add(
  'pass.td',
  P,
  '{passer} to {receiver}, touchdown!',
  '{passer} finds {receiver} in the end zone! Touchdown, {off}!',
  'Caught! {receiver} with the touchdown!',
  '{receiver} gets a foot down in the end zone! Touchdown!',
);
add(
  'pass.td.long',
  P,
  '{passer} launches it... {receiver} has a step... touchdown!',
  "{receiver} is wide open! He's going to score! {yds}, touchdown!",
  '{passer} to {receiver}, and he is gone! Touchdown, {off}!',
);
add(
  'pass.incomplete',
  P,
  'Pass falls incomplete.',
  'Incomplete, intended for {receiver}.',
  '{passer} throws it away.',
  'Overthrown. Incomplete.',
  '{passer} looks for {receiver}. Incomplete.',
  'Broken up! The pass is incomplete.',
  'Nobody there. Incomplete.',
  'Thrown behind {receiver}. Incomplete.',
  "{receiver} can't hang on. Incomplete.",
);
add(
  'pass.pressured',
  P,
  '{passer} has to get rid of it under pressure. Incomplete.',
  'Pressure in the face of {passer}, and the throw falls incomplete.',
);
add(
  'pass.int',
  P,
  'Intercepted! {picker} picks off {passer}!',
  '{passer} throws it right to {picker}. Interception!',
  'Picked off! {picker} jumps the route!',
  '{passer} under pressure... intercepted by {picker}!',
);
add(
  'pass.pick6',
  P,
  'Pick six! {picker} takes it to the house!',
  "Intercepted by {picker}, and he's going to score! Pick six!",
);

// Turnovers and stops
add(
  'fumble.lost',
  P,
  'Fumble! {recoverer} recovers for {def}!',
  'The ball is loose... and {def} comes up with it!',
  'Fumble! And {def} has it!',
);
add(
  'fumble.kept',
  P,
  'Fumble, but {off} falls on it.',
  'The ball is on the ground, and {off} recovers its own fumble.',
);
add(
  'downs',
  P,
  'Stopped short! Turnover on downs.',
  '{def} holds on fourth down!',
  'They come up short. {def} takes over.',
);
add('safety', P, 'Safety! {def} gets two points!', "Tackled in the end zone. That's a safety.");

// Penalties
add(
  'flag.false',
  P,
  'False start on {off}. Back they go.',
  'Flag before the snap. False start, {off}.',
);
add(
  'flag.hold',
  P,
  'Flag on the play. Holding, {off}.',
  'Holding on the offense. That will cost {off}.',
);
add(
  'flag.dpi',
  P,
  'Pass interference on {def}. Automatic first down.',
  'Flag downfield. Pass interference on the defense.',
);
add(
  'flag.opi',
  P,
  'Offensive pass interference. {off} is flagged.',
  'Flag on the receiver. Offensive pass interference.',
);

// Kicking
add(
  'punt',
  P,
  '{punter} punts it away.',
  '{punter} booms it. {yds}.',
  'Punt is away from {punter}.',
  '{punter} with a good punt.',
  '{punter} sends it downfield.',
);
add(
  'punt.touchback',
  P,
  'The punt bounces into the end zone. Touchback.',
  'Into the end zone. Touchback.',
);
add(
  'punt.return',
  P,
  '{returner} fields the punt and brings it back {yds}.',
  'Punt returned by {returner}, {yds}.',
  '{returner} with the return. {yds}.',
);
add(
  'punt.td',
  P,
  "{returner} takes the punt back! He's gone! Touchdown!",
  'Punt return touchdown! {returner} goes the distance!',
);
add(
  'fg.good',
  P,
  'The kick is up... and it is good!',
  '{kicker} drills it from {yds}.',
  'Field goal is good. {kicker} from {yds}.',
  'Right down the middle. Three points.',
);
add(
  'fg.long',
  P,
  '{kicker} has the leg! It is good from {yds}!',
  'From {yds}... it is good! What a kick by {kicker}!',
);
add(
  'fg.miss',
  P,
  'The kick is no good.',
  '{kicker} misses from {yds}.',
  'Wide! No good.',
  'It hooks... no good.',
);
add(
  'fg.winner',
  P,
  '{kicker} for the win... it is good! {off} wins it!',
  'The kick... is good! {kicker} wins it for {off}!',
);
add(
  'xp.good',
  P,
  'The extra point is good.',
  '{kicker} adds the extra point.',
  'The point after is good.',
  'Extra point is through.',
  '{kicker} knocks through the extra point.',
);
add('xp.miss', P, 'The extra point is no good!', 'Missed extra point!');
add('two.good', P, 'Two-point try... good!', 'They go for two, and they get it!');
add('two.fail', P, 'The two-point try fails.', 'They go for two... and come up short.');

// Clock and periods
add('spike', P, '{passer} spikes it to stop the clock.', 'Ball spiked. The clock is stopped.');
add('kneel', P, '{passer} takes a knee.', 'Victory formation. {passer} kneels it down.');
add(
  'kneel.half',
  P,
  '{passer} kneels to run out the half.',
  'They will take a knee and head to the locker room.',
);
add('timeout', P, '{team} calls timeout.', 'Timeout, {team}.', '{team} uses one of its timeouts.');
add(
  'twominute.half',
  P,
  'Two minutes to go in the half.',
  "We're under two minutes before halftime.",
);
add('twominute.game', P, 'Two minutes left in the game.', 'Two minutes to play. Here we go.');
add('period.1', P, "That's the end of the first quarter.", 'End of one.');
add('period.2', P, "That's halftime.", "We've reached the half.");
add('period.3', P, "That's the end of the third quarter.", 'End of three. Fifteen minutes to go.');
add('period.ot', P, "We're going to overtime!", 'Tied at the end of regulation. Overtime!');
add('final', P, "That's the final whistle!", 'And that will do it!', "That's the ballgame!");
add(
  'final.result',
  P,
  '{winner} wins it, {score}.',
  'Final score, {winner} {score}.',
  '{winner} takes this one, {score}.',
);
add(
  'final.upset',
  P,
  'Upset! {winner} knocks off {rank} {loser}!',
  'What an upset! {winner} takes down {rank} {loser}!',
);
add('final.record', P, '{winner} improves to {rec}.', '{winner} moves to {rec} on the season.');
add(
  'final.trophy.keep',
  P,
  '{winner} keeps {trophy}.',
  'And {trophy} stays right where it is, with {winner}.',
);
add(
  'final.trophy.take',
  P,
  '{winner} takes {trophy}!',
  'And {trophy} changes hands. {winner} has it now.',
);
add(
  'final.streak.snap',
  C,
  '{winner} snaps the streak. That one is going to mean a lot.',
  'The streak is over. {winner} finally gets this one.',
);
add(
  'final.rivalry',
  C,
  '{winner} takes the rivalry game. They will be talking about this one all year.',
  'Bragging rights belong to {winner}.',
);
add(
  'final.ot',
  C,
  'What a game! It took overtime to settle it.',
  'Overtime classics like this are why we love college football.',
);
add('final.playoff', C, '{winner} moves on in the playoff.', '{winner} survives and advances.');

// Score updates and situations
add(
  'score.lead',
  P,
  '{leader} leads, {score}.',
  '{leader} on top, {score}.',
  'It is {leader}, {score}.',
);
add('score.tie', P, "We're tied at {num}.", 'All square at {num}.', 'Even at {num}.');
add('next.third', P, 'That brings up {dd}.', '{dd} coming up.');
add('next.fourth', P, '{dd} for {off}.', 'That brings up {dd}. Decision time.');
add('next.goal', P, 'First and goal for {off}.', '{off} has first and goal.');
add('presnap.third', P, '{off} faces {dd}.', '{dd} for {off}.', '{dd}. Big play here.');
add(
  'presnap.fourth',
  P,
  '{off} is going for it on {dd}.',
  '{dd}, and {off} keeps the offense out there.',
);
add('presnap.redzone', P, '{off} in the red zone.', '{off} knocking on the door.');

// Color analyst
add(
  'color.td',
  C,
  "That's a well-designed play. Great execution.",
  'The offensive line gave him a lane, and he did the rest.',
  "You can't defend it any better than that. Just a great play.",
  'They made that look easy.',
);
add(
  'color.drive',
  C,
  '{num} plays on that drive. That is a statement.',
  'A long, methodical drive. {num} plays.',
  'They went right down the field. {num} plays on the drive.',
);
add(
  'color.quick',
  C,
  'That drive took no time at all.',
  'Quick strike! That drive was over in a flash.',
);
add(
  'color.rush100',
  C,
  '{rusher} is over 100 yards rushing today.',
  '{rusher} has {yds} on the ground.',
);
add(
  'color.pass300',
  C,
  '{passer} has thrown for {yds} today.',
  '{passer} is over 300 yards passing.',
);
add(
  'color.rec100',
  C,
  '{receiver} has {yds} receiving today.',
  '{receiver} is having a big day. Over 100 yards.',
);
add(
  'color.multitd',
  C,
  "That's the {ord} touchdown of the day for {star}.",
  'Touchdown number {num} for {star} today.',
);
add(
  'color.passtd',
  C,
  '{passer} has {num} touchdown passes today.',
  'That is {num} touchdown passes for {passer}.',
);
add(
  'color.comeback',
  C,
  '{team} was down {num} in this game. What a comeback!',
  "Don't look now, but {team} has fought all the way back.",
  'Remember when {team} trailed by {num}? Not anymore.',
);
add(
  'color.leadchange',
  C,
  'And we have a new leader!',
  'Back and forth we go!',
  'The lead changes hands again.',
);
add('color.goahead', C, 'That puts them in front.', 'They take the lead!');
add('color.tying', C, 'And we are all even.', 'Tie ballgame!');
add(
  'color.unanswered',
  C,
  "That's {num} unanswered points for {team}.",
  '{team} has scored {num} straight.',
);
add(
  'color.turnover',
  C,
  "You can't turn it over like that.",
  'Huge momentum swing.',
  "That's a back-breaker.",
  'The defense was waiting for that one.',
);
add(
  'color.turnovers',
  C,
  '{team} has turned it over {num} times now.',
  "That's turnover number {num} for {team}.",
);
add(
  'color.sack',
  C,
  'The protection broke down there.',
  'He had no chance. Nobody picked up the rusher.',
  "That's a drive killer.",
  'The pass rush has been relentless.',
);
add(
  'color.third',
  C,
  'Big conversion on third down.',
  'That keeps the drive alive.',
  'Clutch play on third down.',
);
add(
  'color.fourth',
  C,
  'They went for it, and it paid off!',
  'Gutsy call on fourth down, and it works.',
);
add('color.stop', C, 'What a stand by this defense!', 'The defense would not break.');
add(
  'color.bigplay',
  C,
  "That's the kind of speed you can't coach.",
  'Somebody took a bad angle there.',
  'One missed tackle and that happens.',
  'A home-run play.',
);
add('color.redzone', C, 'They are knocking on the door now.', 'Red zone. Now you have to finish.');
add('color.blowout', C, 'This one is getting out of hand.', 'This has turned into a rout.');
add(
  'color.close',
  C,
  'Every snap matters now.',
  'This is what college football is all about.',
  'Tight game, late. Here we go.',
);
add(
  'color.rivalry',
  C,
  'You can feel it. Rivalry games are just different.',
  'The crowd is into it now. This rivalry is alive.',
);
add(
  'color.xpmiss',
  C,
  'That missed kick could come back to haunt them.',
  'You have to make those.',
);
add('color.fgmiss', C, 'He will want that one back.', 'Points left on the field.');
add(
  'color.flag',
  C,
  'Costly penalty there.',
  'You cannot have that. Self-inflicted.',
  'They keep shooting themselves in the foot.',
);
add('color.dpi', C, 'That is a drive extender.', 'Big break for the offense.');
add(
  'color.pick6',
  C,
  'You do not want to throw that in front of a defender who can run.',
  'Six points the other way. Devastating.',
);
add(
  'color.safety',
  C,
  'That is a rare one. Two points and the ball.',
  'Two points, and they get the ball back.',
);
add('color.ot', C, 'Free football! Everybody wins.', 'Overtime! Who wants it more?');
add(
  'color.half',
  C,
  'A lot of football left. Adjustments at halftime will be key.',
  'Plenty to talk about in the locker room.',
);

// ---------------------------------------------------------------------------------------------
// Template parsing

type Piece = { slot?: string; text: string };
const parsed = new Map<string, Piece[]>();
export function pieces(t: Template) {
  let p = parsed.get(t.id);
  if (!p) {
    p = [];
    const re = /\{(\w+)\}/g;
    let at = 0,
      m: RegExpExecArray | null;
    while ((m = re.exec(t.text))) {
      if (m.index > at) p.push({ text: t.text.slice(at, m.index) });
      p.push({ slot: m[1], text: '' });
      at = m.index + m[0].length;
    }
    if (at < t.text.length) p.push({ text: t.text.slice(at) });
    parsed.set(t.id, p);
  }
  return p;
}
export const slotsOf = (t: Template) =>
  pieces(t)
    .filter((x) => x.slot)
    .map((x) => x.slot!);
type SlotValue = { value: Value; type: SlotType };
function render(t: Template, slots: Record<string, SlotValue>): BoothLine | null {
  const p = pieces(t);
  if (p.some((x) => x.slot && !slots[x.slot])) return null;
  const text = p.map((x) => (x.slot ? slots[x.slot].value.text : x.text)).join('');
  return { id: t.id, speaker: t.speaker, text: text.replace(/\s+/g, ' ').trim() };
}

// ---------------------------------------------------------------------------------------------
// The booth

/** Credit columns, in statistics.ts STAT_KEYS order (a test keeps the two in step). */
export const CREDIT_KEYS = [
  'passAttempts',
  'completions',
  'passYards',
  'passTD',
  'passINT',
  'rushAttempts',
  'rushYards',
  'rushTD',
  'receptions',
  'recYards',
  'recTD',
  'tackles',
  'sacks',
  'interceptions',
  'fieldGoals',
  'xp',
  'twoPoints',
  'safeties',
  'punts',
  'puntYards',
  'fumbles',
  'fumblesLost',
  'fumbleRecoveries',
  'defTD',
  'returnTD',
  'returnYards',
  'fieldGoalAttempts',
  'xpAttempts',
  'twoAttempts',
];
const STAT = Object.fromEntries(CREDIT_KEYS.map((k, i) => [i, k])) as Record<number, string>;
type Totals = Record<string, Record<string, number>>;
function rng(seed: string) {
  // FNV-1a hash of the seed, then mulberry32.
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = h >>> 0 || 1;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const namesFromMatch = (m: {
  teams: Record<string, { players: { id: string; name: string; position: string }[] }>;
}): BoothNames =>
  Object.fromEntries(
    Object.entries(m.teams).flatMap(([school, t]) =>
      t.players.map((p) => [p.id, { name: p.name, position: p.position, school }]),
    ),
  );
export const namesFromBox = (box: { lines?: [string, string, string, string, unknown][] }) =>
  Object.fromEntries(
    (box.lines || []).map(([id, name, position, school]) => [id, { name, position, school }]),
  ) as BoothNames;

export type BoothGame = {
  home: string;
  away: string;
  names?: BoothNames;
  context?: BoothContext;
  seed?: string;
};
const scorer = (e: PlayEvent, prev?: PlayEvent) => {
  const dh = e.homeScore - (prev?.homeScore ?? 0),
    da = e.awayScore - (prev?.awayScore ?? 0);
  return { dh, da };
};

/** Reads a play log in order and calls each play. Keeps memory so lines don't repeat and so
 * running totals (yards, touchdowns, unanswered points, comebacks) are known at each play. */
export class Booth {
  private recent: string[] = [];
  private done = -1;
  private totals: Totals = {};
  private drive = { start: 0, snaps: 0, spot: 25, team: '' };
  private driveAtScore = { snaps: 0, yards: 0 };
  private maxDeficit: Record<string, number> = {};
  private unanswered = { team: '', points: 0 };
  private turnovers: Record<string, number> = {};
  private flags: Record<string, boolean> = {};
  constructor(private game: BoothGame) {
    this.maxDeficit = { [game.home]: 0, [game.away]: 0 };
    this.turnovers = { [game.home]: 0, [game.away]: 0 };
  }
  // -- slot helpers
  private school(name: string): SlotValue {
    return { value: value('school', name), type: 'school' };
  }
  private person(id: string | undefined, full = false): SlotValue | undefined {
    const p = id ? this.game.names?.[id] : undefined;
    if (!p) return undefined;
    const last = p.name.split(' ').slice(1).join(' ') || p.name;
    return {
      value: value(full ? 'name' : 'last', full ? p.name : last),
      type: full ? 'name' : 'last',
    };
  }
  private trophy(name: string): SlotValue {
    return { value: value('trophy', name), type: 'trophy' };
  }
  private num(type: SlotType, raw: number | [number, number]): SlotValue {
    return { value: value(type, raw), type };
  }
  private pick(topic: string, slots: Record<string, SlotValue | undefined>, r: () => number) {
    const clean = Object.fromEntries(Object.entries(slots).filter(([, v]) => v)) as Record<
        string,
        SlotValue
      >,
      options = TEMPLATES.filter((t) => t.topic === topic)
        .map((t) => render(t, clean))
        .filter((x): x is BoothLine => !!x);
    if (!options.length) return null;
    const fresh = options.filter((o) => !this.recent.includes(o.id)),
      pool = fresh.length
        ? fresh
        : [...options].sort((a, b) => this.recent.indexOf(a.id) - this.recent.indexOf(b.id)),
      line = fresh.length ? pool[Math.floor(r() * pool.length)] : pool[0];
    this.recent = [...this.recent.filter((x) => x !== line.id), line.id].slice(-60);
    return line;
  }
  // -- running state
  private credit(e: PlayEvent, stat: string) {
    return (e.credits || []).find((c) => STAT[c[2]] === stat)?.[0] || undefined;
  }
  private total(id: string | undefined, stat: string) {
    return id ? this.totals[id]?.[stat] || 0 : 0;
  }
  private absorb(plays: PlayEvent[], i: number) {
    const e = plays[i],
      prev = plays[i - 1];
    for (const [id, , k, n] of e.credits || [])
      if (id) {
        const row = (this.totals[id] ??= {});
        row[STAT[k]] = (row[STAT[k]] || 0) + n;
      }
    const { home, away } = this.game,
      { dh, da } = scorer(e, prev);
    if (dh > 0 || da > 0) {
      const team = dh > 0 ? home : away,
        pts = dh + da;
      this.unanswered =
        this.unanswered.team === team
          ? { team, points: this.unanswered.points + pts }
          : { team, points: pts };
    }
    this.maxDeficit[home] = Math.max(this.maxDeficit[home], e.awayScore - e.homeScore);
    this.maxDeficit[away] = Math.max(this.maxDeficit[away], e.homeScore - e.awayScore);
    if (
      e.type === 'interception' ||
      /Fumble recovered by/.test(e.text) ||
      /Turnover on downs/.test(e.text)
    )
      this.turnovers[e.offense] = (this.turnovers[e.offense] || 0) + 1;
    const scrimmage = ['run', 'scramble', 'sack', 'completion', 'incomplete', 'interception'];
    if (scrimmage.includes(e.type) || e.type === 'penalty') {
      if (this.drive.team !== e.offense)
        this.drive = { start: i, snaps: 0, spot: e.spot, team: e.offense };
      if (e.type !== 'penalty') this.drive.snaps++;
    }
    if (dh > 0 || da > 0)
      this.driveAtScore = { snaps: this.drive.snaps, yards: 100 - this.drive.spot };
    if (e.afterPossession !== e.offense) this.drive.team = '';
  }
  private sync(plays: PlayEvent[], i: number) {
    if (i < this.done) {
      // Rewound (a replay jumped back): rebuild the running state from the start.
      const fresh = new Booth(this.game);
      fresh.recent = this.recent;
      Object.assign(this, fresh);
    }
    while (this.done < i) this.absorb(plays, ++this.done);
  }
  /** Pregame lines: the matchup, rankings, records and rivalry. */
  intro(): BoothCall {
    const { home, away, context: c = {} } = this.game,
      r = rng((this.game.seed || home + away) + ':intro'),
      lines: (BoothLine | null)[] = [],
      slots = { home: this.school(home), away: this.school(away) };
    lines.push(
      this.pick(c.playoff ? 'intro.playoff' : c.neutral ? 'intro.neutral' : 'intro.open', slots, r),
    );
    for (const team of [away, home]) {
      const rank = c.ranks?.[team],
        rec = c.records?.[team];
      if (rank && rank <= 25)
        lines.push(
          this.pick('intro.ranked', { team: this.school(team), rank: this.num('rank', rank) }, r),
        );
      else if (rec && rec[0] + rec[1] > 0 && rec[0] + rec[1] <= 16)
        lines.push(
          this.pick('intro.record', { team: this.school(team), rec: this.num('record', rec) }, r),
        );
    }
    const x = c.rivalry ? c.series : undefined;
    if (x?.renewed) lines.push(this.pick('intro.renewed', {}, r));
    else lines.push(this.pick(c.rivalry ? 'intro.rivalry' : 'intro.color', {}, r));
    if (x) {
      const trophy = this.trophy(x.trophy);
      if (x.holder && [home, away].includes(x.holder))
        lines.push(this.pick('intro.holder', { team: this.school(x.holder), trophy }, r));
      else lines.push(this.pick('intro.trophy', { trophy }, r));
      if (x.streak && x.streak[1] >= 2)
        lines.push(
          this.pick(
            'intro.streak',
            { team: this.school(x.streak[0]), num: this.num('num', x.streak[1]) },
            r,
          ),
        );
      if (x.intensity >= 85 && !x.renewed) lines.push(this.pick('intro.heated', {}, r));
    }
    if (c.tradition) lines.push(this.pick('tradition.' + c.tradition, {}, r));
    return { index: -1, lines: lines.filter((x): x is BoothLine => !!x), mood: 'calm' };
  }
  /**
   * Lines for play `i`. Phases follow the broadcast viewer: 'presnap' sets up the down,
   * 'whistle' calls the result, 'replay' adds analysis. Without a viewer, use 'whistle' with
   * `live` so the call also previews the next down. `final` adds the closing lines.
   */
  call(
    plays: PlayEvent[],
    i: number,
    opts: { phase?: BoothPhase; live?: boolean; final?: boolean } = {},
  ): BoothCall {
    const phase = opts.phase || 'whistle',
      e = plays[i];
    if (!e) return { index: i, lines: [], mood: 'calm' };
    this.sync(plays, i);
    const r = rng((this.game.seed || this.game.home + this.game.away) + ':' + i + ':' + phase),
      out: (BoothLine | null)[] = [];
    let mood: BoothCall['mood'] = 'calm';
    if (phase === 'presnap') {
      const goal = e.distance >= 100 - e.spot,
        dd = this.num('dd', [e.down, goal ? 0 : e.distance]),
        off = this.school(e.offense);
      if (
        ['run', 'scramble', 'sack', 'completion', 'incomplete', 'interception'].includes(e.type)
      ) {
        if (e.down === 4) out.push(this.pick('presnap.fourth', { off, dd }, r));
        else if (e.down === 3) out.push(this.pick('presnap.third', { off, dd }, r));
        else if (e.spot >= 80 && r() < 0.4) out.push(this.pick('presnap.redzone', { off }, r));
      }
      return { index: i, lines: out.filter((x): x is BoothLine => !!x), mood };
    }
    if (phase === 'intro') return this.intro();
    if (phase === 'final') return this.closing(plays);
    if (phase === 'snap' || phase === 'card') return { index: i, lines: [], mood };
    const f = this.facts(plays, i);
    if (phase === 'replay') {
      out.push(this.colorLine(f, r, 1));
      return { index: i, lines: out.filter((x): x is BoothLine => !!x), mood: f.mood };
    }
    out.push(this.mainLine(f, r));
    out.push(this.scoreLine(f, r));
    if (opts.live && !f.scored && !f.turnover && e.afterPossession === e.offense) {
      const next = this.nextLine(f, r);
      if (next) out.push(next);
    }
    const color = this.colorLine(f, r, f.mood === 'big' ? 0.85 : f.mood === 'up' ? 0.45 : 0.18);
    if (color) out.push(color);
    if (opts.final) out.push(...this.finalLines(plays, i, r));
    mood = f.mood;
    return { index: i, lines: out.filter((x): x is BoothLine => !!x), mood };
  }
  private facts(plays: PlayEvent[], i: number) {
    const e = plays[i],
      prev = plays[i - 1],
      { home, away } = this.game,
      { dh, da } = scorer(e, prev),
      scoredBy = dh > 0 ? home : da > 0 ? away : '',
      td = /touchdown/i.test(e.text),
      lostFumble = /Fumble recovered by/.test(e.text),
      downs = /Turnover on downs/.test(e.text),
      turnover = e.type === 'interception' || lostFumble || downs,
      pass = e.type === 'completion' || e.type === 'incomplete' || e.type === 'interception',
      first =
        !td &&
        !turnover &&
        e.afterPossession === e.offense &&
        e.afterDown === 1 &&
        ['run', 'scramble', 'completion'].includes(e.type) &&
        e.gain >= e.distance,
      lead = (h: number, a: number) => (h > a ? home : a > h ? away : ''),
      before = lead(prev?.homeScore ?? 0, prev?.awayScore ?? 0),
      after = lead(e.homeScore, e.awayScore),
      big =
        (['run', 'scramble'].includes(e.type) && e.gain >= 20) ||
        (e.type === 'completion' && e.gain >= 25) ||
        (e.type === 'kickoff' && e.gain >= 40),
      late = (e.quarter === 4 && e.clock <= 300) || e.quarter > 4,
      margin = Math.abs(e.homeScore - e.awayScore),
      rusher = ['run', 'scramble', 'sack'].includes(e.type)
        ? this.credit(e, 'rushAttempts')
        : undefined,
      passer =
        this.credit(e, 'passAttempts') ||
        (e.type === 'scramble' || e.type === 'sack'
          ? rusher
          : e.type === 'kneel' || e.type === 'spike'
            ? e.player
            : undefined),
      receiver = this.credit(e, 'receptions') || (pass ? e.target : undefined),
      mood: BoothCall['mood'] =
        td || turnover || (late && before !== after) || e.type === 'onside'
          ? 'big'
          : big || (first && e.down >= 3) || e.type === 'sack' || scoredBy
            ? 'up'
            : 'calm';
    return {
      e,
      prev,
      dh,
      da,
      scoredBy,
      scored: !!scoredBy,
      td,
      lostFumble,
      downs,
      turnover,
      first,
      before,
      after,
      big,
      late,
      margin,
      rusher,
      passer,
      receiver,
      tackler: this.credit(e, 'tackles'),
      sacker: this.credit(e, 'sacks'),
      picker: this.credit(e, 'interceptions'),
      returner: this.credit(e, 'returnYards'),
      recoverer: this.credit(e, 'fumbleRecoveries'),
      kicker: this.credit(e, 'fieldGoalAttempts') || this.credit(e, 'xpAttempts') || e.player,
      punter: this.credit(e, 'punts'),
      mood,
    };
  }
  private mainLine(f: ReturnType<Booth['facts']>, r: () => number) {
    const { e } = f,
      off = this.school(e.offense),
      def = this.school(e.defense),
      yds = (n: number) => this.num('yards', Math.max(1, Math.min(100, Math.abs(n)))),
      who = {
        rusher: this.person(f.rusher),
        passer: this.person(f.passer),
        receiver: this.person(f.receiver),
        tackler: this.person(f.tackler),
        sacker: this.person(f.sacker),
        picker: this.person(f.picker),
        returner: this.person(f.returner),
        recoverer: this.person(f.recoverer),
        kicker: this.person(f.kicker),
        punter: this.person(f.punter),
      },
      slots = { off, def, ...who },
      then = (
        line: BoothLine | null,
        extra?: string,
        x: Record<string, SlotValue | undefined> = {},
      ) => {
        if (!extra || !line) return line;
        const tail = this.pick(extra, { ...slots, ...x }, r);
        return tail ? join(line, tail) : line;
      };
    switch (e.type) {
      case 'kickoff': {
        const receiving = off,
          spot = this.num('spot', Math.max(1, Math.min(99, e.afterSpot)));
        if (f.td) return this.pick('kick.td', { ...slots, receiving, yds: yds(e.gain) }, r);
        if (!e.gain) return this.pick('kick.touchback', { receiving }, r);
        return this.pick(
          e.gain >= 40 ? 'kick.long' : 'kick.return',
          { ...slots, spot, yds: yds(e.gain) },
          r,
        );
      }
      case 'onside': {
        const kicking = def,
          receiving = off,
          kept = e.afterPossession === e.defense;
        return this.pick(kept ? 'onside.kept' : 'onside.lost', { kicking, receiving }, r);
      }
      case 'run':
      case 'scramble': {
        const qb = e.type === 'scramble',
          base = qb
            ? f.td
              ? 'scramble.td'
              : e.gain > 0
                ? 'scramble.gain'
                : 'scramble.none'
            : f.td
              ? e.gain >= 20
                ? 'run.td.long'
                : 'run.td'
              : e.gain < 0
                ? 'run.loss'
                : e.gain === 0
                  ? 'run.none'
                  : e.gain >= 15
                    ? 'run.big'
                    : f.first
                      ? 'run.first'
                      : e.gain >= 4
                        ? 'run.medium'
                        : 'run.short',
          line = this.pick(
            base,
            { ...slots, passer: qb ? who.passer : undefined, yds: yds(e.gain) },
            r,
          );
        return then(line, this.turnoverTopic(f), {});
      }
      case 'sack':
        return then(this.pick('sack', { ...slots, yds: yds(e.gain) }, r), this.turnoverTopic(f));
      case 'completion': {
        const base = f.td
            ? e.gain >= 25
              ? 'pass.td.long'
              : 'pass.td'
            : e.gain >= 25
              ? 'pass.big'
              : e.gain <= 0
                ? 'pass.loss'
                : f.first
                  ? 'pass.first'
                  : 'pass.short',
          line = this.pick(base, { ...slots, yds: yds(e.gain) }, r);
        return then(line, this.turnoverTopic(f));
      }
      case 'incomplete':
        return then(
          this.pick(/Pressure/.test(e.text) ? 'pass.pressured' : 'pass.incomplete', slots, r),
          f.downs ? 'downs' : undefined,
        );
      case 'interception':
        return this.pick(f.td ? 'pass.pick6' : 'pass.int', slots, r);
      case 'penalty':
        return this.pick(
          /^False start/.test(e.text)
            ? 'flag.false'
            : /^Defensive pass/.test(e.text)
              ? 'flag.dpi'
              : /^Offensive pass/.test(e.text)
                ? 'flag.opi'
                : 'flag.hold',
          slots,
          r,
        );
      case 'punt':
        return this.pick(
          f.td
            ? 'punt.td'
            : /touchback/.test(e.text)
              ? 'punt.touchback'
              : f.returner && /returned/.test(e.text)
                ? 'punt.return'
                : 'punt',
          {
            ...slots,
            returner: f.returner ? who.returner : undefined,
            yds: yds(f.returner ? this.lastCredit(e, 'returnYards') : e.gain),
          },
          r,
        );
      case 'field-goal': {
        const good = /is good/.test(e.text),
          dist = 117 - e.spot,
          winner =
            good &&
            f.late &&
            f.before !== e.offense &&
            f.after === e.offense &&
            (e.quarter > 4 || e.clock <= 10);
        return this.pick(
          winner ? 'fg.winner' : !good ? 'fg.miss' : dist >= 50 ? 'fg.long' : 'fg.good',
          { ...slots, yds: yds(dist) },
          r,
        );
      }
      case 'try': {
        const two = /Two-point/.test(e.text),
          good = /succeeds|is good/.test(e.text);
        return this.pick(
          two ? (good ? 'two.good' : 'two.fail') : good ? 'xp.good' : 'xp.miss',
          slots,
          r,
        );
      }
      case 'spike':
        return this.pick('spike', slots, r);
      case 'kneel':
        // the booth calls the victory formation once, not every snap of it
        if (f.prev?.type === 'kneel' && f.prev.quarter === e.quarter) return null;
        return this.pick(e.quarter === 2 ? 'kneel.half' : 'kneel', slots, r);
      case 'timeout': {
        const team = e.text.startsWith(this.game.home) ? this.game.home : this.game.away;
        return this.pick('timeout', { team: this.school(team) }, r);
      }
      case 'two-minute':
        return this.pick(e.quarter === 2 ? 'twominute.half' : 'twominute.game', {}, r);
      case 'period':
        if (/Final/.test(e.text)) return this.pick('final', {}, r);
        if (/Overtime/.test(e.text)) return this.pick('period.ot', {}, r);
        return e.quarter <= 3 ? this.pick('period.' + e.quarter, {}, r) : null;
    }
    return null;
  }
  private lastCredit(e: PlayEvent, stat: string) {
    return (e.credits || []).filter((c) => STAT[c[2]] === stat).reduce((n, c) => n + c[3], 0);
  }
  private turnoverTopic(f: ReturnType<Booth['facts']>) {
    if (f.lostFumble) return 'fumble.lost';
    if (/Offense recovers its fumble/.test(f.e.text)) return 'fumble.kept';
    if (f.downs) return 'downs';
    if (/Safety/.test(f.e.text)) return 'safety';
    return undefined;
  }
  private scoreLine(f: ReturnType<Booth['facts']>, r: () => number) {
    const { e } = f,
      updates =
        (e.type === 'try' ||
          (e.type === 'field-goal' && f.scored) ||
          (/Safety/.test(e.text) && f.scored) ||
          (e.type === 'period' && e.quarter <= 3)) &&
        !(e.type === 'period' && e.homeScore + e.awayScore === 0);
    if (!updates) return null;
    if (e.homeScore === e.awayScore)
      return this.pick('score.tie', { num: this.num('num', e.homeScore) }, r);
    const leader = e.homeScore > e.awayScore ? this.game.home : this.game.away,
      hi = Math.max(e.homeScore, e.awayScore),
      lo = Math.min(e.homeScore, e.awayScore);
    return this.pick(
      'score.lead',
      { leader: this.school(leader), score: this.num('score', [hi, lo]) },
      r,
    );
  }
  private nextLine(f: ReturnType<Booth['facts']>, r: () => number) {
    const { e } = f;
    if (!['run', 'scramble', 'sack', 'completion', 'incomplete', 'penalty'].includes(e.type))
      return null;
    const goal = e.afterDistance >= 100 - e.afterSpot,
      dd = this.num('dd', [e.afterDown, goal ? 0 : e.afterDistance]),
      off = this.school(e.offense);
    if (e.afterDown === 1 && goal && e.spot + 0 < 90 && e.afterSpot >= 90)
      return this.pick('next.goal', { off }, r);
    if (e.afterDown === 4) return this.pick('next.fourth', { off, dd }, r);
    if (e.afterDown === 3 && r() < 0.6) return this.pick('next.third', { off, dd }, r);
    return null;
  }
  private colorLine(f: ReturnType<Booth['facts']>, r: () => number, chance: number) {
    if (r() > chance) return null;
    const { e } = f,
      c = this.game.context || {},
      team = (s: string) => this.school(s),
      options: [string, Record<string, SlotValue | undefined>][] = [];
    if (f.scoredBy && f.td) {
      const star = f.e.type === 'completion' ? f.receiver : f.rusher || f.returner || f.picker,
        tds = star
          ? this.total(star, 'rushTD') +
            this.total(star, 'recTD') +
            this.total(star, 'returnTD') +
            this.total(star, 'defTD')
          : 0;
      if (star && tds >= 2 && tds <= 6)
        options.push([
          'color.multitd',
          { star: this.person(star), ord: this.num('ordinal', tds), num: this.num('num', tds) },
        ]);
      const ptd = this.total(f.passer, 'passTD');
      if (e.type === 'completion' && ptd >= 3)
        options.push([
          'color.passtd',
          { passer: this.person(f.passer), num: this.num('num', ptd) },
        ]);
      if (
        f.before !== f.scoredBy &&
        (f.after === f.scoredBy || !f.after) &&
        this.maxDeficit[f.scoredBy] >= 14 &&
        !this.flags['comeback:' + f.scoredBy]
      ) {
        this.flags['comeback:' + f.scoredBy] = true;
        options.unshift([
          'color.comeback',
          { team: team(f.scoredBy), num: this.num('num', this.maxDeficit[f.scoredBy]) },
        ]);
      }
      if (this.driveAtScore.snaps >= 9)
        options.push(['color.drive', { num: this.num('num', this.driveAtScore.snaps) }]);
      else if (
        this.driveAtScore.snaps > 0 &&
        this.driveAtScore.snaps <= 3 &&
        e.type !== 'interception'
      )
        options.push(['color.quick', {}]);
      if (e.type === 'interception') options.push(['color.pick6', {}]);
      options.push(['color.td', {}]);
    }
    if (
      f.scoredBy &&
      this.unanswered.team === f.scoredBy &&
      this.unanswered.points >= 14 &&
      this.unanswered.points <= 63
    )
      options.push([
        'color.unanswered',
        { team: team(f.scoredBy), num: this.num('num', this.unanswered.points) },
      ]);
    if (f.scoredBy && f.before && f.after && f.before !== f.after)
      options.push(['color.leadchange', {}]);
    else if (f.scoredBy && !f.before && f.after) options.push(['color.goahead', {}]);
    else if (f.scoredBy && f.before && !f.after) options.push(['color.tying', {}]);
    if (f.turnover && e.type !== 'interception' && !f.downs) options.push(['color.turnover', {}]);
    if (e.type === 'interception' && !f.td) options.push(['color.turnover', {}]);
    if (f.turnover) {
      const n = this.turnovers[e.offense];
      if (n >= 3 && n <= 9)
        options.push(['color.turnovers', { team: team(e.offense), num: this.num('num', n) }]);
    }
    if (f.downs) options.push(['color.stop', {}]);
    if (e.type === 'sack') options.push(['color.sack', {}]);
    if (f.first && e.down === 3) options.push(['color.third', {}]);
    if (f.first && e.down === 4) options.push(['color.fourth', {}]);
    if (f.big && !f.td) options.push(['color.bigplay', {}]);
    const crossed = (id: string | undefined, stat: string, mark: number) =>
      id && this.total(id, stat) >= mark && this.total(id, stat) - Math.max(0, e.gain) < mark;
    if (crossed(f.rusher, 'rushYards', 100) && e.type === 'run')
      options.push([
        'color.rush100',
        {
          rusher: this.person(f.rusher),
          yds: this.num('yards', Math.min(100, this.total(f.rusher, 'rushYards'))),
        },
      ]);
    if (crossed(f.passer, 'passYards', 300))
      options.push([
        'color.pass300',
        {
          passer: this.person(f.passer),
          yds: this.num('yards', Math.min(100, this.total(f.passer, 'passYards'))),
        },
      ]);
    if (crossed(f.receiver, 'recYards', 100))
      options.push([
        'color.rec100',
        {
          receiver: this.person(f.receiver),
          yds: this.num('yards', Math.min(100, this.total(f.receiver, 'recYards'))),
        },
      ]);
    if (e.type === 'try' && /misses/.test(e.text)) options.push(['color.xpmiss', {}]);
    if (e.type === 'field-goal' && /misses/.test(e.text)) options.push(['color.fgmiss', {}]);
    if (e.type === 'penalty')
      options.push([/^Defensive/.test(e.text) ? 'color.dpi' : 'color.flag', {}]);
    if (/Safety/.test(e.text) && f.scored) options.push(['color.safety', {}]);
    if (e.type === 'period' && e.quarter === 2) options.push(['color.half', {}]);
    if (e.type === 'period' && /Overtime/.test(e.text)) options.push(['color.ot', {}]);
    if (f.scoredBy && f.margin >= 28 && !this.flags.blowout) {
      this.flags.blowout = true;
      options.push(['color.blowout', {}]);
    }
    if (f.late && f.margin <= 8 && !f.scoredBy && r() < 0.3) options.push(['color.close', {}]);
    if (c.rivalry && f.mood === 'big' && r() < 0.3) options.push(['color.rivalry', {}]);
    if (
      e.spot < 80 &&
      e.afterSpot >= 80 &&
      e.afterPossession === e.offense &&
      !f.scored &&
      r() < 0.3
    )
      options.push(['color.redzone', {}]);
    for (const [topic, slots] of options) {
      // Specific observations first; the generic ones fill in when those were just used.
      const line = this.pick(topic, slots, r);
      if (line) return line;
    }
    return null;
  }
  /** Closing lines after the last play: result or upset, record, stakes. */
  closing(plays: PlayEvent[]): BoothCall {
    const i = plays.length - 1;
    if (i < 0) return { index: i, lines: [], mood: 'calm' };
    this.sync(plays, i);
    const r = rng((this.game.seed || this.game.home + this.game.away) + ':closing');
    return {
      index: i,
      lines: this.finalLines(plays, i, r).filter((x): x is BoothLine => !!x),
      mood: 'big',
    };
  }
  private finalLines(plays: PlayEvent[], i: number, r: () => number): (BoothLine | null)[] {
    const e = plays[i],
      { home, away, context: c = {} } = this.game;
    if (e.homeScore === e.awayScore) return [];
    const winner = e.homeScore > e.awayScore ? home : away,
      loser = winner === home ? away : home,
      hi = Math.max(e.homeScore, e.awayScore),
      lo = Math.min(e.homeScore, e.awayScore),
      out: (BoothLine | null)[] = [];
    if (e.type !== 'period') out.push(this.pick('final', {}, r));
    const lr = c.ranks?.[loser],
      wr = c.ranks?.[winner];
    if (lr && lr <= 25 && (!wr || wr > lr + 5))
      out.push(
        this.pick(
          'final.upset',
          { winner: this.school(winner), loser: this.school(loser), rank: this.num('rank', lr) },
          r,
        ),
      );
    else
      out.push(
        this.pick(
          'final.result',
          { winner: this.school(winner), score: this.num('score', [hi, lo]) },
          r,
        ),
      );
    const rec = c.records?.[winner];
    if (rec && !c.playoff && rec[0] + rec[1] < 16)
      out.push(
        this.pick(
          'final.record',
          { winner: this.school(winner), rec: this.num('record', [rec[0] + 1, rec[1]]) },
          r,
        ),
      );
    if (c.playoff) out.push(this.pick('final.playoff', { winner: this.school(winner) }, r));
    else if (c.rivalry && c.series) {
      const x = c.series,
        slots = { winner: this.school(winner), trophy: this.trophy(x.trophy) };
      out.push(
        this.pick(x.holder === winner ? 'final.trophy.keep' : 'final.trophy.take', slots, r),
      );
      if (x.streak && x.streak[1] >= 3 && x.streak[0] !== winner)
        out.push(this.pick('final.streak.snap', { winner: this.school(winner) }, r));
    } else if (c.rivalry) out.push(this.pick('final.rivalry', { winner: this.school(winner) }, r));
    else if (e.quarter > 4) out.push(this.pick('final.ot', {}, r));
    return out;
  }
}
/** Two lines from the same speaker read as one: a play call followed by its consequence. */
function join(a: BoothLine, b: BoothLine): BoothLine {
  return {
    id: a.id + '+' + b.id,
    speaker: a.speaker,
    text: a.text + ' ' + b.text,
  };
}
