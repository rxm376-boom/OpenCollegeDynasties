/** Proposed data boundary. These types require no model files or Three.js objects. */
export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number];
export type SimSeconds = number;
export type EntityId = string;

export interface Transform {
  readonly position: Vec3;
  readonly rotation: Quat;
}
export interface TransformKey {
  readonly localSeconds: number;
  readonly position: Vec3;
  readonly rotation: Quat;
}
export interface TransformCurve {
  readonly interpolation: 'linear-position-shortest-slerp-rotation';
  readonly keys: readonly TransformKey[];
}
export type ProxyShape =
  | { readonly kind: 'sphere'; readonly radiusM: number }
  | { readonly kind: 'capsule'; readonly radiusM: number; readonly totalHeightM: number };
export interface BodyProfile {
  readonly id: string;
  readonly referenceHeightM: number;
  readonly collider: Extract<ProxyShape, { kind: 'capsule' }>;
}
export interface BallCollisionProfile {
  readonly id: string;
  /** The long axis of a capsule is canonical local Y. */
  readonly shape: ProxyShape;
}
export interface ContactProxy {
  readonly id: string;
  readonly shape: ProxyShape;
  readonly transform: TransformCurve;
}
export interface MotionMarker {
  readonly id: string;
  readonly localSeconds: number;
  readonly meaning: 'release-window' | 'contact-window' | 'recoverable' | 'complete';
}
export interface MotionProfile {
  readonly id: string;
  readonly actionId: string;
  readonly sport: 'basketball' | 'football';
  readonly readiness: 'provisional' | 'approved';
  readonly compatibleBodyProfiles: readonly string[];
  readonly mode: 'once' | 'loop';
  readonly durationSeconds: number;
  readonly allowedClockRate: readonly [number, number];
  readonly phases: readonly {
    readonly id: string;
    readonly fromSeconds: number;
    readonly toSeconds: number;
  }[];
  readonly markers: readonly MotionMarker[];
  readonly movement: 'controller' | 'trajectory';
  /** Cumulative character-root transform in canonical local coordinates. */
  readonly trajectory: TransformCurve | null;
  /** Ball-center sockets, not bare wrist-joint positions. */
  readonly anchors: Readonly<Record<string, TransformCurve>>;
  readonly contacts: readonly ContactProxy[];
  readonly interruptions: readonly {
    readonly fromSeconds: number;
    readonly toSeconds: number;
    readonly reasons: readonly ('input' | 'block' | 'contact' | 'lost-ball' | 'dead-ball')[];
  }[];
}
export interface MotionSet {
  readonly id: string;
  readonly bodyProfiles: readonly BodyProfile[];
  readonly profiles: readonly MotionProfile[];
}
export interface ActionClock {
  readonly referenceTime: SimSeconds;
  readonly localSecondsAtReference: number;
  readonly rate: number;
}
export interface PoseCursor {
  readonly profileId: string;
  readonly localSeconds: number;
}
export interface ActionInstance {
  readonly id: string;
  readonly profileId: string;
  readonly startedAt: SimSeconds;
  readonly clock: ActionClock;
  readonly entry: null | {
    readonly fromPose: PoseCursor;
    readonly startedAt: SimSeconds;
    readonly endsAt: SimSeconds;
    readonly easing: 'smoothstep';
  };
  readonly interaction: null | { readonly id: string; readonly role: string };
}
export interface RootState {
  /** Ground-root origin; y includes authoritative terrain height and airborne lift. */
  readonly position: Vec3;
  readonly facingYaw: number;
  readonly velocity: Vec3;
  readonly yawVelocity: number;
  readonly ground: { readonly heightM: number; readonly normal: Vec3; readonly supported: boolean };
}
export interface AthleteState {
  readonly id: EntityId;
  readonly teamId: string;
  readonly bodyProfileId: string;
  readonly bodyScale: number;
  readonly appearanceKey: string;
  readonly root: RootState;
  readonly action: ActionInstance;
}
export interface BallState {
  readonly id: EntityId;
  readonly collisionProfileId: string;
  readonly pose: Transform;
  readonly velocity: Vec3;
  readonly angularVelocity: Vec3;
  /** Rules-level control is distinct from physical attachment. */
  readonly possession: null | { readonly teamId: string; readonly athleteId: EntityId | null };
  readonly constraint:
    | {
        readonly kind: 'attached';
        readonly athleteId: EntityId;
        readonly actionInstanceId: string;
        readonly anchorId: string;
      }
    | {
        readonly kind: 'free';
        readonly flightId: string;
      };
}
export interface PairDefinition {
  readonly id: string;
  readonly roleProfiles: Readonly<Record<string, string>>;
  readonly entry: Readonly<
    Record<string, { readonly localPosition: Vec3; readonly localYaw: number }>
  >;
  readonly maximumAlignmentDistanceM: number;
  readonly maximumAlignmentYawRadians: number;
  readonly maximumRelativeEntrySpeedMps: number;
}
export interface InteractionState {
  readonly id: string;
  readonly definitionId: string;
  readonly participants: Readonly<Record<string, EntityId>>;
  readonly anchor: { readonly position: Vec3; readonly yaw: number };
  readonly clock: ActionClock;
  readonly status: 'aligning' | 'active' | 'finished' | 'interrupted';
}
interface EventBase {
  readonly sequence: number;
  readonly at: SimSeconds;
}
export type SimulationEvent = EventBase &
  (
    | {
        readonly kind: 'action.started';
        readonly athleteId: EntityId;
        readonly actionInstanceId: string;
      }
    | {
        readonly kind: 'action.interrupted';
        readonly athleteId: EntityId;
        readonly actionInstanceId: string;
        readonly reason: string;
        readonly replacementInstanceId: string;
      }
    | {
        readonly kind: 'ball.released';
        readonly ballId: EntityId;
        readonly actionInstanceId: string;
        readonly markerId: string;
        readonly cycle: number;
      }
    | {
        readonly kind: 'ball.attached';
        readonly ballId: EntityId;
        readonly athleteId: EntityId;
        readonly actionInstanceId: string;
        readonly anchorId: string;
      }
    | {
        readonly kind: 'ball.deflected';
        readonly ballId: EntityId;
        readonly byAthleteId: EntityId;
        readonly newFlightId: string;
      }
    | {
        readonly kind: 'interaction.changed';
        readonly interactionId: string;
        readonly status: InteractionState['status'];
      }
  );
export interface RenderFrame {
  readonly matchId: string;
  readonly sequence: number;
  readonly time: SimSeconds;
  readonly tickIndex: number;
  readonly kind: 'tick-boundary' | 'critical-transition';
  readonly athletes: readonly AthleteState[];
  readonly ball: BallState;
  readonly interactions: readonly InteractionState[];
  /** Ordered events since the previous emitted frame; state is post-event at this time. */
  readonly events: readonly SimulationEvent[];
  /** Explicit match resets/teleports must not be interpolated. */
  readonly discontinuities: readonly EntityId[];
}
export interface InputCommand {
  readonly id: string;
  readonly sequence: number;
  readonly applyAtTick: number;
  readonly athleteId: EntityId;
  readonly intent: 'move' | 'aim' | 'request-action' | 'cancel-action';
  readonly direction: Vec3 | null;
  readonly requestedActionId: string | null;
  readonly targetEntityId: EntityId | null;
}
export interface ClockSync {
  readonly simulationTime: SimSeconds;
  readonly monotonicHostTimeMs: number;
}
export interface RendererBootstrap {
  readonly matchId: string;
  readonly sport: 'basketball' | 'football';
  readonly tickHz: number;
  readonly motionSet: MotionSet;
  readonly ballProfiles: readonly BallCollisionProfile[];
  readonly pairs: readonly PairDefinition[];
  readonly mode: 'placeholder' | 'skinned';
}
export interface RendererPort {
  prepare(bootstrap: RendererBootstrap): Promise<void>;
  ingest(frame: RenderFrame, clock: ClockSync): void;
  render(monotonicHostTimeMs: number): void;
  dispose(): void;
}
/** A future asset binding may use one complete clip or privately assembled segments. */
export interface AssetBinding {
  readonly profileId: string;
  readonly bodyProfileId: string;
  readonly modelKey: string;
  readonly rigKey: string;
  readonly rootMotionNode: string;
  readonly segments: readonly {
    readonly clipKey: string;
    readonly timeMap: readonly {
      readonly actionLocalSeconds: number;
      readonly clipSeconds: number;
    }[];
  }[];
  readonly anchorBindings: Readonly<Record<string, string>>;
  readonly maximumAnchorErrorM: number;
  readonly maximumVisualCorrectionM: number;
}
