import type { FootballRuntime, Toss } from './football-runtime';
import { WaitOn } from './live-hud';

type TossChoice = { label: string; detail?: string; choose: () => void };
type TossPrompt = { title: string; choices?: TossChoice[] };

function tossPrompt(rt: FootballRuntime, toss: Toss, overtime: boolean): TossPrompt | null {
  switch (toss.step) {
    case 'call':
    case 'ot-call': {
      const call =
        toss.step === 'ot-call'
          ? (heads: boolean) => rt.callOvertime(heads)
          : (heads: boolean) => rt.callToss(heads);
      return {
        title: toss.step === 'ot-call' || overtime ? 'Overtime Toss' : 'Coin Toss',
        choices: [
          { label: 'Heads', choose: () => call(true) },
          { label: 'Tails', choose: () => call(false) },
        ],
      };
    }
    case 'wait':
      return { title: overtime ? 'Overtime' : 'Coin Toss' };
    case 'choose':
      return {
        title: 'You Won the Toss',
        choices: [
          {
            label: 'Receive',
            detail: 'Return the kick',
            choose: () => rt.chooseToss('receive'),
          },
          {
            label: 'Kick',
            detail: 'Kick off first',
            choose: () => rt.chooseToss('kick'),
          },
          {
            label: 'Defer',
            detail: 'Pick an end',
            choose: () => rt.chooseToss('defer'),
          },
        ],
      };
    case 'goal':
      return {
        title: 'Pick Your Goal',
        choices: [
          { label: 'Defend Left', choose: () => rt.chooseGoal(true) },
          { label: 'Defend Right', choose: () => rt.chooseGoal(false) },
        ],
      };
    case 'kickoff':
      return null;
    case 'ot-choose':
      return {
        title: toss.won ? 'You Won the Toss' : 'Your Choice',
        choices: [
          {
            label: 'Defense',
            detail: 'Play defense first',
            choose: () => rt.chooseOvertime('defense'),
          },
          {
            label: 'Offense',
            detail: 'Take the first possession',
            choose: () => rt.chooseOvertime('offense'),
          },
        ],
      };
    case 'ot-first':
      return {
        title: toss.receive === rt.user ? 'You Go First' : `${rt.them} Goes First`,
        choices: [{ label: 'Start Overtime', choose: () => rt.kickoff() }],
      };
  }
}

export function FootballTossPanel({
  runtime,
  toss,
  overtime,
  waitOn,
}: {
  runtime: FootballRuntime;
  toss: Toss;
  overtime: boolean;
  waitOn: string | null;
}) {
  const prompt = tossPrompt(runtime, toss, overtime);
  if (!prompt) return null;
  const { title, choices } = prompt;
  return (
    <section className="live-panel live-toss" data-theme="dark" aria-label={title}>
      <h2>{title}</h2>
      {toss.step === 'wait' && waitOn && <WaitOn school={waitOn} />}
      {choices && (
        <div className="live-toss-choices">
          {choices.map(({ label, detail, choose }) => (
            <button
              key={label}
              type="button"
              className={choices.length === 1 ? 'primary' : undefined}
              onClick={choose}
            >
              {label}
              {detail && <small>{detail}</small>}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
