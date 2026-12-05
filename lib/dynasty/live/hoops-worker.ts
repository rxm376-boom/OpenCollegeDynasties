// The live basketball engine's worker (live-link.ts): the page's live game plays its stretches
// here.
// the dynasty's rules load from their entry point first, as on the page and in the dynasty
// worker: the rule modules read each other's tables as they load, in that order
import '../engine';
import { hoopsHost } from './hoops-record';
import { serve } from './live-link';

serve(hoopsHost);
