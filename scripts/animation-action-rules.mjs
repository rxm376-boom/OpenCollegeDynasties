// Declarative screening rules. Matching supplies candidates, never gameplay approval.
const description = (pattern) => ({ source: 'description', pattern });
const bank = (...values) => ({ source: 'bank', values });
const event = (pattern) => ({ source: 'event-name', pattern });
const measure = (field, op, value) => ({ source: 'measurement', field, op, value });
const rule = (id, tier, explanation, ...conditions) => ({ id, tier, explanation, all: conditions });
const text = (id, pattern, explanation = 'Existing description names this physical movement.') =>
  rule(id, 'description', explanation, description(pattern));
const context = (id, explanation, ...conditions) => rule(id, 'context', explanation, ...conditions);
const component = (id, explanation, ...conditions) =>
  rule(id, 'component', explanation, ...conditions);
const running = '\\b(?:run(?:ning)?|jog(?:ging)?)\\b';
const walking = '\\bwalk(?:ing)?\\b';
const groundRise =
  '(?:ris(?:e|es|ing)|get(?:s|ting)? up).*(?:ground|floor|prone|lying|kneel|seated)|(?:ground|floor|prone|lying).*(?:ris(?:e|es|ing)|stand)|fall.*(?:and|then) rise';
const armsForward = '(?:arms?|hands?).*(?:forward|extended)|forward.*reach';
const overhead = 'overhead|hands? raised|arms? raised|raised.arms?|raised.hands?';
const moveVariants = ['limited-travel', 'traveling', 'lateral-left', 'lateral-right'];
const handVariants = ['left-handed-action', 'right-handed-action'];
const paired = [
  'partner alignment and synchronization',
  'contact time',
  'entry and recovery states',
];
const ball = [
  'ball attachment/release/contact time',
  'action handedness',
  'complete action versus sequence ingredient',
];
const action = (id, name, rules, options = {}) => ({
  id,
  name,
  roles: ['player'],
  priority: 'core',
  rules,
  requiredVariants: [],
  needs: ['entry/exit compatibility', 'foot placement and root-motion policy'],
  ...options,
});
const motion = [
  action(
    'stance.idle',
    'Standing idle / ready stance',
    [
      text(
        'idle-description',
        '^standing (?:idle|still|weight shift|with subtle|with small)|^standing pose$',
      ),
    ],
    { excludeDescription: 'seated|overhead|raised|arms extended|rest pose', allowConstant: true },
  ),
  action(
    'stance.crouch',
    'Crouched ready stance',
    [text('crouch-pose', '^(?:crouched|bent.over|low) (?:stance|pose)|^crouched stance$')],
    { allowConstant: true },
  ),
  action('move.walk', 'Walking', [text('walk-description', walking)], {
    requiredVariants: moveVariants,
  }),
  action('move.run', 'Running / jogging', [text('run-description', running)], {
    requiredVariants: moveVariants,
  }),
  action(
    'move.turn',
    'Turning footwork',
    [text('turn-description', '\\bturn(?:ing|s)?\\b|directional change')],
    {
      excludeCategories: ['fall', 'ground', 'ground-recovery', 'recovery'],
      requiredVariants: ['turn-small', 'turn-large'],
    },
  ),
  action(
    'move.stop',
    'Movement to standing / stop candidates',
    [
      text(
        'stop-description',
        'walk to standing|steps into standing|(?:run|running|walk|walking).*(?:stop|stand(?:ing)?)',
      ),
    ],
    {
      needs: [
        'whether description spans a complete stop',
        'entry speed and deceleration',
        'final stance',
      ],
    },
  ),
  action(
    'move.backpedal',
    'Backward locomotion',
    [
      text(
        'backward-description',
        'backpedal|(?:walk|run|step).*backward|backward.*(?:walk|run|step)',
      ),
    ],
    {
      excludeCategories: ['fall', 'ground', 'recovery', 'ground-recovery'],
      requiredVariants: moveVariants,
    },
  ),
  action(
    'jump.takeoff',
    'Jump / takeoff components',
    [
      text(
        'takeoff-description',
        'into (?:a )?jump|takeoff|jump with|crouch(?:ing)?.*jump|jump and reach',
      ),
    ],
    {
      requiredVariants: ['left-foot-takeoff', 'right-foot-takeoff', 'two-foot-takeoff'],
      needs: ['takeoff foot', 'takeoff/airborne/landing sequence boundaries'],
    },
  ),
  action(
    'jump.landing',
    'Landing / recovery components',
    [
      text('landing-description', '\\bland(?:ing)?\\b'),
      context(
        'landing-event',
        'Named landing event associates the clip with landing; its time is absent.',
        event('Sfx_PlyrLanding'),
      ),
    ],
    {
      needs: [
        'actual foot contact time',
        'whether landing is inside this clip',
        'entry airborne state and recovery',
      ],
    },
  ),
  action(
    'reaction.fall',
    'Falling / ground reaction',
    [text('fall-description', '\\bfall(?:s|ing)?\\b|tumble|roll.*(?:ground|floor)')],
    {
      requiredVariants: ['fall-forward-description', 'fall-backward-description'],
      needs: [
        'ground placement',
        'whether clip also contains recovery',
        'contact state if used in a contest',
      ],
    },
  ),
  action(
    'recovery.getup',
    'Getting up / ground recovery',
    [text('getup-description', groundRise)],
    {
      needs: [
        'whether recovery ends standing or in a low pose',
        'ground placement',
        'sequence boundaries',
      ],
    },
  ),
];
export const basketball = [
  ...motion,
  action(
    'move.cut',
    'Cuts / changes of direction',
    [
      context(
        'cut-bank-motion',
        'Cutting bank plus a turn or direction-change description.',
        bank('cutting'),
        description('turn|directional change'),
      ),
      component(
        'cut-bank-component',
        'Cutting-bank membership without an explicit direction-change description.',
        bank('cutting'),
      ),
    ],
    { requiredVariants: moveVariants },
  ),
  action(
    'defense.shuffle',
    'Lateral defensive-footwork candidates',
    [
      context(
        'lateral-low-footwork',
        'Court-movement bank and a low side-step description; defensive purpose is unconfirmed.',
        bank('cutting', 'locomotion'),
        description('(?:low|crouched).*side steps|side steps.*(?:low|crouch)'),
      ),
    ],
    {
      requiredVariants: ['lateral-left', 'lateral-right'],
      needs: [
        'defensive stance suitability',
        'foot contacts and facing',
        'not a confirmed defensive assignment',
      ],
    },
  ),
  action(
    'dribble.limited-travel',
    'Dribble-tagged clips with limited travel',
    [
      context(
        'dribble-limited',
        'Dribble/bounce event plus root path no greater than 0.15m.',
        event('Sfx_Dribble|EVENT_BALL_BOUNCE'),
        measure('travelM', 'lte', 0.15),
      ),
    ],
    { requiredVariants: handVariants, needs: ball },
  ),
  action(
    'dribble.traveling',
    'Dribble-tagged clips with travel',
    [
      context(
        'dribble-travel',
        'Dribble/bounce event plus root path greater than 0.15m.',
        event('Sfx_Dribble|EVENT_BALL_BOUNCE'),
        measure('travelM', 'gt', 0.15),
      ),
    ],
    { requiredVariants: [...handVariants, ...moveVariants], needs: ball },
  ),
  action(
    'dribble.pickup',
    'Dribble pickup',
    [
      context(
        'pickup-cooccurrence',
        'Dribble and catch cues co-occur; their order and pickup purpose remain unconfirmed.',
        event('Sfx_Dribble|EVENT_BALL_BOUNCE'),
        event('Sfx_Catch'),
      ),
      component(
        'pickup-dribble-component',
        'Dribble-tagged motion only; no pickup association.',
        event('Sfx_Dribble|EVENT_BALL_BOUNCE'),
      ),
    ],
    {
      requiredVariants: handVariants,
      needs: [...ball, 'event order and explicit pickup suitability'],
    },
  ),
  action(
    'dribble.crossover',
    'Crossover / change of ball hand',
    [
      text('crossover-description', 'crossover|cross.over|switch.*hand'),
      component(
        'crossover-dribble-component',
        'Dribble-tagged material only; two hand tags do not prove a crossover.',
        event('Sfx_Dribble|EVENT_BALL_BOUNCE'),
      ),
    ],
    {
      requiredVariants: ['left-to-right-action', 'right-to-left-action'],
      needs: ['ordered ball-hand transfer', 'two generic hand tags are insufficient'],
    },
  ),
  action(
    'pass.general',
    'Passing-bank candidates',
    [
      context(
        'passing-bank',
        'Passing-bank membership associates the clip with passing, not a specific pass type.',
        bank('passing'),
      ),
    ],
    { requiredVariants: [...handVariants, 'limited-travel', 'traveling'], needs: ball },
  ),
  action(
    'pass.chest',
    'Chest pass',
    [
      text('chest-pass-description', 'chest pass'),
      component(
        'chest-pass-component',
        'Passing-bank arm motion; chest-pass subtype is not established.',
        bank('passing'),
        measure('overheadFraction', 'lte', 0.1),
      ),
    ],
    {
      requiredVariants: ['limited-travel', 'traveling'],
      needs: [...ball, 'chest-pass subtype confirmation'],
    },
  ),
  action(
    'pass.bounce',
    'Bounce pass',
    [
      text('bounce-pass-description', 'bounce pass'),
      component(
        'bounce-pass-component',
        'Passing-bank material; a bounce event alone cannot establish a bounce pass.',
        bank('passing'),
      ),
    ],
    {
      requiredVariants: handVariants,
      needs: [...ball, 'pass-to-floor trajectory and bounce-pass subtype'],
    },
  ),
  action(
    'pass.overhead',
    'Overhead pass',
    [
      text('overhead-pass-description', 'overhead pass'),
      component(
        'overhead-pass-component',
        'Passing bank and raised-hand measurement only; overhead-pass subtype is unconfirmed.',
        bank('passing'),
        measure('overheadFraction', 'gt', 0.2),
      ),
    ],
    {
      requiredVariants: ['limited-travel', 'traveling'],
      needs: [...ball, 'overhead-pass subtype confirmation'],
    },
  ),
  action(
    'receive.general',
    'Catch / receiving candidates',
    [
      context(
        'catch-event',
        'Named catch event associates the clip with a catch; contact time and outcome are absent.',
        event('Sfx_Catch'),
      ),
    ],
    {
      requiredVariants: [
        ...handVariants,
        'limited-travel',
        'traveling',
        'high-ball-contact',
        'low-ball-contact',
      ],
      needs: ball,
    },
  ),
  action(
    'shot.general',
    'Shooting-bank candidates',
    [
      context(
        'shooting-bank',
        'Shooting-bank membership; complete shot versus ingredient remains unknown.',
        bank('shooting'),
      ),
    ],
    { requiredVariants: [...handVariants, 'limited-travel', 'traveling'], needs: ball },
  ),
  action(
    'shot.airborne',
    'Airborne shooting components',
    [
      context(
        'airborne-shot',
        'Shooting bank and an airborne/jumping description.',
        bank('shooting'),
        description('airborne|jump|takeoff'),
      ),
    ],
    { requiredVariants: handVariants, needs: [...ball, 'takeoff/release/landing boundaries'] },
  ),
  action(
    'shot.set',
    'Set shot / free-throw candidates',
    [
      text('set-shot-description', 'set shot|free.throw'),
      component(
        'standing-shot-component',
        'Shooting-bank standing or bent stance; set-shot/free-throw purpose is not established.',
        bank('shooting'),
        description('standing|bent.*stance|crouched.*stance'),
      ),
    ],
    { requiredVariants: handVariants, needs: [...ball, 'set-shot/free-throw suitability'] },
  ),
  action(
    'shot.layup',
    'Layup',
    [
      text('layup-description', 'layup|lay.up'),
      component(
        'layup-component',
        'Moving airborne shooting material only; no layup identification.',
        bank('shooting'),
        description('airborne|jump|takeoff'),
        measure('travelM', 'gt', 0.15),
      ),
    ],
    {
      requiredVariants: [...handVariants, 'left-foot-takeoff', 'right-foot-takeoff'],
      needs: [...ball, 'layup versus other airborne finish'],
    },
  ),
  action(
    'finish.dunk',
    'Dunk / rim-interaction candidates',
    [
      context(
        'dunk-event',
        'Named dunk/rim-release event supplies an association, not verified stage timing.',
        event('Sfx_SlamDunk|Sfx_SlamBig|Sfx_RimRelease'),
      ),
      context(
        'dunk-bank',
        'Dunk-bank membership; may be approach, airborne or recovery material.',
        bank('dunking', 'dunking-alternate'),
      ),
    ],
    {
      requiredVariants: [
        ...handVariants,
        'one-hand-finish',
        'two-hand-finish',
        'left-foot-takeoff',
        'right-foot-takeoff',
        'two-foot-takeoff',
      ],
      needs: [
        ...ball,
        'rim alignment and attachment',
        'approach/finish/release/landing boundaries',
      ],
    },
  ),
  action(
    'defense.block',
    'Block-attempt candidates',
    [
      context(
        'block-event',
        'Named block event is a classification cue; outcome and timing remain unknown.',
        event('Sfx_Block'),
      ),
      component(
        'backboard-component',
        'Backboard-slap cue is not sufficient to identify a defensive block.',
        event('Sfx_BackboardSlap'),
      ),
    ],
    { requiredVariants: handVariants, needs: [...ball, 'defensive versus other rim interaction'] },
  ),
  action(
    'defense.steal',
    'Steal-attempt candidates',
    [
      context(
        'steals-bank',
        'Steals-bank membership; possession success/failure is not established.',
        bank('steals'),
      ),
    ],
    { requiredVariants: handVariants, needs: [...ball, 'opponent and ball alignment'] },
  ),
  action(
    'rebound.general',
    'Rebound',
    [
      text('rebound-description', 'rebound'),
      component(
        'rebound-jump-component',
        'Jumping-bank raised-hand motion only; rebound purpose is unconfirmed.',
        bank('jumping'),
        measure('overheadFraction', 'gt', 0.2),
      ),
    ],
    {
      requiredVariants: [...handVariants, 'high-ball-contact', 'low-ball-contact'],
      needs: [...ball, 'rebound versus other jump/reach', 'airborne/landing sequence'],
    },
  ),
  action('defense.boxout', 'Box out', [text('boxout-description', 'box.out')], { needs: paired }),
  action(
    'reaction.contact',
    'Collision / contact-reaction candidates',
    [
      context(
        'collision-event',
        'Named collision cue; no partner pairing is supplied.',
        event('HumanImpact_Collision'),
      ),
      context(
        'collision-bank',
        'Collision-bank membership; reaction stage is unconfirmed.',
        bank('collisions'),
      ),
    ],
    { needs: paired },
  ),
  action(
    'secondary.bench',
    'Bench / seated movement',
    [context('bench-bank', 'Bench-bank membership.', bank('bench'))],
    { allowConstant: true, priority: 'secondary' },
  ),
  action(
    'secondary.celebration',
    'Celebration / reaction',
    [context('celebration-bank', 'Celebration-bank membership.', bank('celebrations'))],
    { priority: 'secondary' },
  ),
  action(
    'staff.gesture',
    'Staff gestures / reactions',
    [text('staff-gesture', 'arm|hand|gestur|clap|weight shift|turn|standing')],
    {
      roles: ['staff'],
      priority: 'secondary',
      allowConstant: true,
      needs: ['coach/referee suitability and any signal meaning remain unconfirmed'],
    },
  ),
];
export const football = [
  ...motion.map((a) => ({ ...a, rules: a.rules.filter((r) => r.id !== 'landing-event') })),
  action(
    'move.cut',
    'Cuts / changes of direction',
    [
      text(
        'cut-description',
        'turning running|running steps with a turn|running.*turn|turn.*running',
      ),
    ],
    { requiredVariants: moveVariants },
  ),
  action(
    'snap.general',
    'Snap',
    [
      text('snap-description', '\\bsnap'),
      component(
        'snap-low-reach',
        'Low/crouched forward reach only; no snap association.',
        description('crouch|bent'),
        description(armsForward),
      ),
    ],
    { needs: [...ball, 'center/QB alignment', 'snap purpose and sequence'] },
  ),
  action(
    'handoff.general',
    'Handoff',
    [
      text('handoff-description', 'hand.?off'),
      component(
        'handoff-reach',
        'Forward arm reach without high overhead reach; handoff purpose unconfirmed.',
        description(armsForward),
        measure('overheadFraction', 'lte', 0.1),
      ),
    ],
    { requiredVariants: handVariants, needs: [...ball, 'two-player hand/ball synchronization'] },
  ),
  action(
    'throw.general',
    'Forward throwing',
    [
      text('throw-description', 'throw|pass release'),
      component(
        'throw-arm-swing',
        'Arm swing or overhead reach only; no throwing association.',
        description('arm swing|swing.*arm|one arm overhead'),
      ),
    ],
    {
      requiredVariants: [...handVariants, 'limited-travel', 'traveling'],
      needs: [...ball, 'throw versus other arm action'],
    },
  ),
  action(
    'receive.general',
    'Receiving / ball-contact candidates',
    [
      text('catch-description', 'catch|receiv|intercept'),
      component(
        'receive-reach',
        'Reach or hands-to-chest motion only; no ball-contact or possession evidence.',
        description('reach|hands to chest'),
      ),
    ],
    {
      requiredVariants: [
        ...handVariants,
        'high-ball-contact',
        'low-ball-contact',
        'limited-travel',
        'traveling',
      ],
      needs: ball,
    },
  ),
  action(
    'block.engage',
    'Block engagement / sustained block',
    [
      text('block-description', 'block|engag|push'),
      component(
        'block-crouched-arms',
        'Crouched forward-arm motion only; no opponent/contact evidence.',
        description('crouch|bent'),
        description(armsForward),
      ),
    ],
    { needs: paired },
  ),
  action(
    'block.release',
    'Block release / disengagement',
    [text('disengage-description', 'disengag|block release')],
    { needs: paired },
  ),
  action(
    'tackle.general',
    'Tackle interaction',
    [
      text('tackle-description', 'tackle'),
      component(
        'tackle-reaction',
        'Fall/ground-reaction material only; does not identify a tackle or paired attacker motion.',
        description('fall|tumble'),
      ),
    ],
    {
      requiredVariants: ['front-contact', 'rear-contact', 'side-contact'],
      needs: [...paired, 'carrier/tackler roles and partner clip pairing'],
    },
  ),
  action(
    'ball.loose-recovery',
    'Loose-ball pickup / recovery',
    [
      text('loose-ball-description', 'fumble|loose.ball|pick.*ball'),
      component(
        'loose-ball-low-reach',
        'Low forward reach only; no ball recovery evidence.',
        description('crouch|low|bent'),
        description('reach|hands forward'),
      ),
    ],
    { needs: [...ball, 'ball-on-ground alignment and recovery purpose'] },
  ),
  action(
    'kick.general',
    'Place kick / kickoff',
    [
      text('kick-description', '\\bkick'),
      component(
        'kick-knee-component',
        'Standing knee-lift material only; no kicking association.',
        description('standing knee lifts'),
      ),
    ],
    {
      requiredVariants: ['left-foot-kick', 'right-foot-kick'],
      needs: ['striking foot and ball-contact time', 'kick purpose and approach sequence'],
    },
  ),
  action(
    'punt.general',
    'Punt',
    [
      text('punt-description', '\\bpunt'),
      component(
        'punt-knee-component',
        'Standing knee-lift material only; no punt association.',
        description('standing knee lifts'),
      ),
    ],
    {
      requiredVariants: ['left-foot-kick', 'right-foot-kick'],
      needs: [...ball, 'ball drop and striking foot synchronization'],
    },
  ),
  action('stance.kneel', 'Kneeling / kneel transition', [text('kneel-description', 'kneel')], {
    allowConstant: true,
    needs: [
      'kneeling motion versus recovery ingredient',
      'ball and dead-ball logic if used for a QB kneel',
    ],
  }),
  action('ball.spike', 'Ball spike', [text('spike-description', '\\bspike')], {
    needs: [...ball, 'spike purpose and release direction'],
  }),
  action('hands.open', 'Open-hand attachment poses', [text('open-hand', 'open hand')], {
    roles: ['hands'],
    priority: 'attachment',
    allowConstant: true,
    requiredVariants: ['left-hand-rig', 'right-hand-rig'],
    needs: ['attachment skeleton and intended grip'],
  }),
  action('hands.flex', 'Finger curl / hand motion', [text('finger-motion', 'curl|extend|finger')], {
    roles: ['hands'],
    priority: 'attachment',
    requiredVariants: ['left-hand-rig', 'right-hand-rig'],
    needs: ['attachment skeleton and grip synchronization'],
  }),
  action(
    'staff.coach-gesture',
    'Coach gestures / reactions',
    [text('coach-gesture', 'arm|hand|gestur|clap|turn|standing')],
    {
      roles: ['coach'],
      priority: 'secondary',
      allowConstant: true,
      needs: ['sideline use and transition suitability'],
    },
  ),
  action(
    'staff.referee-gesture',
    'Referee gestures / movement',
    [text('referee-gesture', 'arm|hand|gestur|clap|turn|standing|jog')],
    {
      roles: ['referee'],
      priority: 'secondary',
      allowConstant: true,
      needs: ['specific signal meaning and officiating timing remain unconfirmed'],
    },
  ),
];
export const commonExclusions = {
  playerCoreBanks: ['bench', 'celebrations', 'coaches'],
  referencePose: 'static rest pose|static arms.out rest pose',
};

// Ranking preferences select representative candidates, not proven best animations.
const normalPosture = text(
  'ordinary-upright-posture-preference',
  '^(?!.*(?:seated|kneel|lying|floor|ground|fall)).*',
  'Prefer descriptions without an explicit ground/seated/kneeling state for this initial on-court shortlist; retain all matches in the pool.',
);
const preferences = {
  'pass.general': [normalPosture],
  'pass.chest': [normalPosture],
  'pass.bounce': [normalPosture],
  'pass.overhead': [normalPosture],
  'shot.general': [
    normalPosture,
    text(
      'shooting-hand-pose-preference',
      'hands? near (?:face|head)|raised.hands?',
      'Hand-near-head descriptions are useful shooting ingredients, not confirmed release frames.',
    ),
  ],
  'shot.airborne': [normalPosture],
  'stance.idle': [
    component(
      'limited-travel-preference',
      'Limited measured travel is preferable for a standing stance.',
      measure('travelM', 'lte', 0.15),
    ),
  ],
  'move.walk': [
    text('plain-walk-preference', '^walking(?: steps?| stride)?$'),
    component(
      'walking-continuity',
      'Close endpoint posture supports reviewing a walking cycle.',
      measure('endpointRmsM', 'lte', 0.12),
    ),
  ],
  'move.run': [
    text('plain-run-preference', '^(?:running|jogging)(?: stride| steps)?$'),
    component(
      'running-continuity',
      'Close endpoint posture supports reviewing a running cycle.',
      measure('endpointRmsM', 'lte', 0.12),
    ),
  ],
  'move.turn': [
    component(
      'measured-turn-preference',
      'Reliable heading changes by at least 15 degrees.',
      measure('turnDegrees', 'gte', 15),
    ),
  ],
  'jump.takeoff': [
    text('takeoff-stage-preference', 'into (?:a )?jump|crouch(?:ing)?.*jump|takeoff'),
  ],
  'jump.landing': [text('landing-stage-preference', '^landing|^lowering.*landing')],
  'recovery.getup': [text('recovery-stage-preference', '^(?:ris(?:e|es|ing)|gets? up)')],
};
for (const sport of [basketball, football])
  for (const a of sport) {
    a.rankingPreferences = preferences[a.id] || [];
    if (a.id === 'move.turn') a.excludeDescription = 'airborne|jump|torso turning';
    if (a.id === 'move.backpedal')
      a.rules = [
        text(
          'explicit-backward-locomotion',
          '^backpedal|^(?:steps|stepping|walking|running) backward|^backward (?:steps|walking|running)',
        ),
        component(
          'backward-mention-component',
          'Backward body lean with steps does not establish backward locomotion.',
          description('backward'),
          description('steps|walk|run'),
        ),
      ];
  }
