import type { CSSProperties } from 'react';

export type PlayCallKind =
  | 'foul'
  | 'and-one'
  | 'touchdown'
  | 'penalty'
  | 'first-down'
  | 'fumble'
  | 'interception';

export function LivePlayCall({
  call,
  accent,
}: {
  call?: {
    key: number;
    kind: PlayCallKind;
    title: string;
    detail?: string;
    award?: string;
    outcome?: string;
  };
  accent?: CSSProperties;
}) {
  return (
    <div className="live-play-call-region" role="status" aria-atomic="true">
      {call && (
        <div key={call.key} className="live-play-call" data-kind={call.kind} style={accent}>
          <div className="live-play-call-text">
            <strong>{call.title}</strong>
            {call.detail && <span>{call.detail}</span>}
          </div>
          {call.award && (
            <div className="live-play-call-award">
              <b>{call.award}</b>
              {call.outcome && <span>{call.outcome}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
