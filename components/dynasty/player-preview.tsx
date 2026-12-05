'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import type { BasketballStylePreview } from '../../lib/dynasty/hoops/player-styles';
import type { PlayerAppearance } from '../../lib/dynasty/player-appearance';
import { playerPortraitUrl } from '../../lib/dynasty/player-appearance';
import type { PlayerPreviewScene } from './player-preview-scene';
import './styles/player-preview.css';

export type PlayerPreviewProps = {
  sport: 'football' | 'basketball';
  id: string;
  name: string;
  school?: string | null;
  number?: number;
  height?: number;
  weight?: number;
  appearance: PlayerAppearance;
  closeup: boolean;
  stylePreview?: BasketballStylePreview;
  onCapture: (capture: (() => string) | null) => void;
};

export default function PlayerPreview(props: PlayerPreviewProps) {
  return <PreviewCanvas key={props.sport + ':' + props.id} {...props} />;
}

function PreviewCanvas(props: PlayerPreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<PlayerPreviewScene | null>(null);
  const current = useRef(props);
  const drag = useRef<{ pointer: number; x: number } | null>(null);
  const [state, setState] = useState<'loading' | 'updating' | 'error' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [styleStatus, setStyleStatus] = useState('');

  useLayoutEffect(() => {
    current.current = props;
    viewer.current?.update(props);
  }, [props]);

  useEffect(() => {
    let closed = false;
    const element = canvas.current!;
    const fail = () => {
      if (closed) return;
      setState('error');
      current.current.onCapture(null);
    };
    function contextLost(event: Event) {
      event.preventDefault();
      fail();
      viewer.current?.dispose();
      viewer.current = null;
    }
    element.addEventListener('webglcontextlost', contextLost);
    current.current.onCapture(null);
    void import('./player-preview-scene')
      .then(({ PlayerPreviewScene }) => {
        if (closed) return;
        viewer.current = new PlayerPreviewScene(
          element,
          current.current,
          (status) => {
            if (closed) return;
            setState((previous) =>
              status === 'loading' && (previous === 'ready' || previous === 'updating')
                ? 'updating'
                : status,
            );
            current.current.onCapture(status === 'ready' ? viewer.current!.capture : null);
          },
          (message) => {
            if (!closed) setStyleStatus(message);
          },
        );
      })
      .catch(fail);
    return () => {
      closed = true;
      drag.current = null;
      element.removeEventListener('webglcontextlost', contextLost);
      viewer.current?.dispose();
      viewer.current = null;
      current.current.onCapture(null);
    };
  }, [props.id, props.sport, attempt]);

  const turn = Math.PI / 8;
  return (
    <div className="player-preview" data-preview-state={state}>
      <canvas
        key={attempt}
        ref={canvas}
        aria-label={'3D preview of ' + props.name}
        role="img"
        onPointerDown={(e) => {
          if (state !== 'ready' || !e.isPrimary || e.button !== 0) return;
          drag.current = { pointer: e.pointerId, x: e.clientX };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current?.pointer !== e.pointerId) return;
          viewer.current?.rotate((e.clientX - drag.current.x) * 0.013);
          drag.current.x = e.clientX;
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      />
      {(state === 'loading' || state === 'error') && (
        <div className="player-preview-placeholder">
          <img
            src={
              props.appearance.portrait ||
              playerPortraitUrl(props.sport, props.id, props.appearance)
            }
            alt=""
            width={112}
            height={112}
          />
          <span role="status">
            {state === 'loading' ? 'Loading player' : '3D preview unavailable'}
          </span>
          {state === 'error' && (
            <button
              type="button"
              onClick={() => {
                setState('loading');
                setAttempt((a) => a + 1);
              }}
            >
              Retry preview
            </button>
          )}
        </div>
      )}
      {props.stylePreview && styleStatus && state === 'ready' && (
        <span className="studio-preview-message" role="status">
          {styleStatus}
        </span>
      )}
      {state === 'ready' && (
        <div className="player-preview-rotation" role="group" aria-label="Rotate player">
          <button
            type="button"
            className="icon-btn"
            aria-label="Rotate player left"
            onClick={() => viewer.current?.rotate(-turn)}
          >
            <RotateCcw size={17} />
          </button>
          <span aria-hidden="true">Rotate</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Rotate player right"
            onClick={() => viewer.current?.rotate(turn)}
          >
            <RotateCw size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
