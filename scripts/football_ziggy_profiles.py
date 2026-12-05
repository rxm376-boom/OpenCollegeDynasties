"""Translate archived Ziggy reads into combinations of observable football facts."""

import re

# These phrases describe facts outside the live broadcast contract, or incomplete reads.
UNSUPPORTED = re.compile(
    r"\b(?:um|uh|nfl|madden|super bowl|pro bowl|hall of fame|playoffs?|championship|"
    r"falcons|packers|jets|vikings|giants|cowboys|bills|patriots|colts|ravens|steeler\w*|"
    r"chargers|broncos|bengals|redskins|rams|seahawks|browns|dolphins|eagles|"
    r"bay (?:packers|buccaneers)|new england|new york|new orleans|san francisco|"
    r"this season|last season|last year|career|franchise|league|his (?:life|age|career|health)|"
    r"league[- ]leading|all pro|we (?:talked|were talking|spoke)|he told (?:me|us)|"
    r"when i (?:played|was|coached)|i remember|in practice|in the locker room|"
    r"hurt|injur\w+|medical|concussion|torn|sprain\w*|(?:broke|broken) (?:his|the)|"
    r"tape (?:study|on his)|hurricane|fog|lightning|sleet|blizzard|"
    r"replay booth|challenge[ds]?|reviewed|reverse[ds]? the call|call stand\w*|"
    r"(?:he(?:'s| is)|they(?:'re| are)) (?:one of|known for|always)|"
    r"best (?:player|team|back|quarterback|receiver)|most (?:talented|dangerous|valuable)|"
    r"nobody (?:better|does it)|stats|statistics|season|mvp|(?:the|his) record|record(?:ed)? (?:high|low)|"
    r"tom brady|peyton manning|brett favre|john madden|and (?:al|john|pat)\b)\b", re.I
)
INCOMPLETE = re.compile(
    r"^(?:by |with |for |to |at |on the |which |of |from )|"
    r"\b(?:and|of|to|at|from|in|that|he|they|but|a|an|the|then|when|is|are|their|his)$",
    re.I,
)
REPLAY = re.compile(
    r"\b(?:watch (?:this|here|him|it)|look (?:at (?:this|him|the replay)|here)|"
    r"see (?:here|it again)|on (?:the|this) replay|take (?:another|a) look|slow motion)\b", re.I
)
SETUP = re.compile(
    r"\b(?:will (?:have|want|need|try|likely|probably)|might (?:try|go|throw|run|kick)|"
    r"may (?:try|go|throw|run|kick)|would (?:go|expect|run|kick)|"
    r"what (?:i'd|they'll) do|we'll see if|(?:they'll|they're going to) (?:try|want|look|"
    r"need|have to|throw|run|kick|go)|they(?:'ve| have) (?:got |)to (?:go|try|kick|run|pass)|"
    r"they (?:need|want) to (?:go|try|kick|run|pass)|gonna (?:go|try|kick|throw|run))\b", re.I
)
OUTCOME = re.compile(
    r"\b(?:that (?:play|time|pass|catch|run|one)|this (?:play|catch|run) (?:was|worked)|"
    r"on that (?:play|one)|(?:just|already) (?:got|made|went|picked|gave|took|scored)|"
    r"did (?:a|an)|(?:caught|picked|broke|forced|sacked|dropped|failed|lost)\b|"
    r"(?:he|they) (?:got|took|gave|found|found|made|threw))\b", re.I
)

# A positive observation sets one fact. Other explicit claims add their own guards below.
RESULT_LEADS = {
    "completion": r"\b(?:good|nice|great|beautiful|excellent|perfect) (?:pass(?! rush| protection| play| attempt)|throw|catch|reception)|\b(?:makes?|made) the catch|\b(?:completed?|completes) (?:a|the|that|this) pass|\b(?:caught|pulled|hauls?|hauled) (?:it|that|the (?:pass|ball)) (?:in|cleanly)|\b(?:found|finds|hit|hits) (?:his|the|an) (?:target|open man|open receiver)|\bcame up with the catch\b",
    "incomplete": r"\b(?:couldn't|could not|didn't) (?:get it there|hold on to (?:the ball|it)|make the catch|come up with it|haul it in|hang on)|\bincomplet\w+|\b(?:throws?|threw|pass|ball|throw) (?:it )?(?:was |is )?(?:high|low|over his head|off the mark|too far)|\b(?:overthrew|overshot|underthrew|missed his (?:man|target))",
    "drop": r"\b(?:drops?|dropped) (?:it|the (?:ball|pass)|one)|\blet (?:it|the ball) (?:get away|go through his hands)|\bcatch (?:he|you) (?:has|have) to make",
    "deflection": r"\b(?:tipped|deflected|knocked|knocks|bats|batted|tips) (?:it|the ball|the pass) (?:away|down|in the air)|\b(?:broke|breaks) up (?:the pass|that pass)|\b(?:good|nice) (?:deflection|breakup)",
    "interception": r"\b(?:intercept\w+|pick(?:s|ed)? (?:it|him|the pass) off|comes away with the takeaway)\b",
    "sack": r"\b(?:sacked|gets? (?:a|the|another) sack|credited with a sack|drag\w* (?:him|the quarterback) down|sack on (?:that|the) play|big sack)\b",
    "fumble": r"\b(?:fumble[ds]?|knock\w* (?:the ball|it) loose|strips? the ball|pops? loose)\b",
    "rush": r"\b(?:the (?:run|rush|carry)|on the ground|took the handoff|gave it to the back|handed it off|(?:back|runner|ball carrier) (?:hit|went|found|follows?|got|gets)|(?:good|nice|great|tough|strong|solid) (?:run|rush|carry)|(?:find|hit) (?:the|a) hole)\b",
    "scramble": r"\b(?:quarterback (?:took off|decided to run|scrambles?|scrambled)|(?:left|got out of) the pocket (?:and|to) run|scrambles? (?:for|out of))\b",
    "conversion": r"\b(?:moves? the chains|new set of downs|convert(?:ed|s)? (?:for|on)|(?:get|got|gets|picked up|pick up|picks up|enough for) (?:a|the|that) first down)\b",
    "short": r"\b(?:came|comes|falls|fell|stopped|held|was) (?:up |him )?short (?:of (?:the|a) (?:marker|first down|line to gain))|\bdidn't get (?:the|a) first down\b",
    "touchdown": r"\b(?:scores?|scored|went in|goes in|got in|gets in|puts it in|took it in) (?:for (?:the|a|another) (?:touchdown|score)|from)|\btouchdown (?:pass|run|catch|return)|\b(?:go|went|got|gets|takes it|took it) (?:all the way|into the end zone)\b|\bfor (?:a|the|another) touchdown\b",
    "kick-made": r"\b(?:knocks? (?:the kick|it) through|(?:field goal|kick) (?:is |was )?good|puts it through|successful field goal|splits? the uprights|goes right through the uprights)\b",
    "kick-missed": r"\b(?:(?:kick|field goal|attempt) (?:was |is )?no good|miss(?:es|ed) (?:the|that|his) (?:field goal|kick|attempt)|kick (?:went|goes) wide|just off the mark)\b",
    "kick-blocked": r"\b(?:blocked (?:the kick|kick|field goal|punt)|(?:kick|punts?) (?:is |was )?blocked)\b",
    "punt": r"\b(?:got|gets) (?:his|the) punt away|\b(?:after|on) (?:that|the) punt\b|\b(?:good|great|nice|perfect) punt\b",
    "kick-return": r"\b(?:kick|kickoff|punt) return\b|\breturn(?:er)? (?:did|does|took|got|gets|managed|broke|ran|found)\b",
    "fair-catch": r"\bfair catch\b",
    "touchback": r"\btouchback\b",
    "penalty": r"\b(?:that|the) (?:penalty|flag|infraction)|\b(?:called for|flagged for)\b|\b(?:offside|holding|pass interference|false start) (?:call|penalty)\b",
    "sideline": r"\b(?:stepped|went|goes|forced|knocked|pushed) (?:him )?out of bounds|\b(?:got|gets) (?:his|both|a) feet? down (?:by|near) the sideline",
    "defense-win": r"\b(?:good|great|excellent) (?:stop|defense|coverage)|\b(?:give|credit to) (?:the|that) defense|\b(?:defense|defender) (?:came|comes) up big|\b(?:gave|give) him nowhere to go|\b(?:did|do) (?:a|an) (?:good|great|nice) job (?:of )?(?:stopping|containing|getting to)\b",
    "offense-win": r"\b(?:nice|great|good|big) (?:play|gain|job) (?:by the offense|on that play)|\b(?:are|were) really executing|\beverything (?:worked|was working) (?:there|on that play)|\b(?:nice|great|good) job (?:there |of )?(?:moving the ball|getting some yards)\b",
}

RESULT_LEADS.update({
    "completion": RESULT_LEADS["completion"] + r"|\b(?:hit(?:s)? him in stride|holds on to (?:it|the ball)|hangs on to (?:it|the ball)|gets? it to his (?:receiver|man)|pulls? in (?:that|the|this) (?:pass|ball)|(?:got|gets) it (?:complete|to his receiver)|(?:good|great) connection)\b",
    "incomplete": RESULT_LEADS["incomplete"] + r"|\b(?:couldn't get it to him|misses his man|missed him|(?:bad|poor) throw|the throw missed|pass got away from him|went right through his hands|(?:receiver|target) was (?:covered|wide open) and)\b",
    "rush": RESULT_LEADS["rush"] + r"|\b(?:burst (?:through|into) (?:the|a) hole|picks up yards on the ground|ran (?:up|through|around|to)|(?:runner|back) (?:just )?takes? off|(?:got|gets) (?:some|the extra) yardage on the ground|turned upfield with the ball|made it through the hole)\b",
    "conversion": RESULT_LEADS["conversion"] + r"|\b(?:gets? (?:past|beyond) the marker|gets? there for the first|good for (?:a|the) first|(?:has|have) (?:a|the) fresh set of downs|(?:did|does) enough for the first|gets? just enough to convert)\b",
    "short": RESULT_LEADS["short"] + r"|\b(?:won't have enough for (?:a|the) first|(?:does|did) not net enough for (?:the|a) first|can't get (?:the|a) first|just short|unable to get (?:a|the) first)\b",
    "touchdown": RESULT_LEADS["touchdown"] + r"|\b(?:takes it in|powers (?:it|his way) in|ran it in|run it in|in for six|got to the end zone|made it into the end zone|over the goal line|hits him for six)\b",
    "sack": RESULT_LEADS["sack"] + r"|\b(?:take him down for (?:a|the) sack|gets? (?:to|after) (?:him|the quarterback) for (?:a|the) sack|got to (?:the|their) quarterback|brought (?:him|the quarterback) down)\b",
    "drive-moving": r"\b(?:this offense is clicking|offense (?:is|was) really clicking|clicking on offense|move the ball (?:like that|well)|marching down (?:the|this) field|driving the ball downfield|putting together a (?:good|nice|strong) drive|methodically moving|moving the ball (?:methodically|well|pretty well)|one first down after another|this offense is really moving)\b",
    "drive-stalled": r"\b(?:they can't get anything going|couldn't get anything going|could not get (?:anything|something) going|stalled (?:on the drive|out)|three and out|three-and-out|this series didn't go anywhere)\b",
    "rush-struggling": r"\b(?:running game (?:is|was|has been) (?:pretty )?(?:non.?existent|shut down|bottled up)|haven't had (?:much|any) success (?:running|on the ground)|can't get (?:the|their) run(?:ning game)? going|no run game)\b",
    "rush-effective": r"\b(?:success (?:running the ball|on the ground)|running game (?:is|has been|was) (?:going|working|effective|strong)|really (?:getting|moving) it on the ground|(?:moving|moved) the ball on the ground)\b",
    "pass-effective": r"\b(?:passing game (?:is|has been|was) (?:clicking|working|effective)|he's hitting his receivers|success (?:through the air|throwing the ball)|chewing up yards (?:through the air|throwing))\b",
    "big-gain": r"\b(?:big gain|huge gain|big pickup|huge pickup|big chunk of yards|explosive gain)\b",
    "small-gain": r"\b(?:short gain|small gain|minimal gain|only (?:a|got a) little yardage|didn't get much out of)\b",
    "no-gain": r"\b(?:no gain|didn't go anywhere|nowhere to run|nowhere to go|didn't (?:pick up|get) any yards)\b",
    "lost-yards": r"\b(?:loss of yards|loss on (?:that|the) play|lost yards|lost yardage|pushed back for a loss)\b",
    "fourth-stop": r"\b(?:turned (?:it|the ball) over on downs|stopped (?:him|them) on fourth down|couldn't convert on fourth down|didn't make it on fourth)\b",
    "pass-pressure": r"\b(?:couldn't set his feet|made him throw before he wanted|rushed the pass|didn't have time to throw|got in the quarterback's face|flushed him out of the pocket|forced (?:the|their) quarterback to hurry)\b",
    "pass-protected": r"\b(?:pocket presence|time to look downfield|plenty of time (?:back there|to throw|to find)|(?:line|protection) gave him time|got plenty of protection|had time to find his target)\b",
    "rival-score": r"\b(?:answered with a score|comes right back with a touchdown|matched (?:that|the|their) touchdown)\b",
    "tackle": r"\b(?:good|nice|great|solid|strong) (?:open field )?tackle|\b(?:wraps?|wrapped) (?:him|the runner) up\b",
    "broken-tackle": r"\b(?:broke|breaks|busts through|shrugged off|ran through) (?:a|the|his|that) tackle\b",
    "return-stop": r"\b(?:coverage (?:got|gets|came) down there|special teams coverage (?:came|got|gets)|cover team (?:made|makes|gets|got))\b",
})

RESULT_LEADS.update({
    "sack": RESULT_LEADS["sack"] + r"|\b(?:brings him down behind the line|got to the passer|blew right past the blocker|(?:got|gets) in for a sack|takes down the quarterback)\b",
    "tackle": RESULT_LEADS["tackle"] + r"|\b(?:dropp?(?:ed|s) him in open field|brings him down with|gang tackle|good job wrapping up|a shoe.?string tackle|(?:stopped|stood) him up)\b",
    "block": r"\b(?:good|great|nice|solid|big|excellent) block(?:ing)?\b|\bopens? up (?:a|the|that) (?:hole|lane|crease)|\bpicks? up (?:the|a) block\b",
    "catch-open": r"\b(?:wide open|nobody (?:near|around) him|finds himself all alone)\b[^.]{0,30}\b(?:caught|catch|ball|got|gets|makes|hands)\b|\b(?:caught|catch|got|gets|throw)\b[^.]{0,20}\bwide open\b",
    "catch-contested": r"\b(?:catch in traffic|in a crowd of defenders|hauls it in with (?:a|the) defender|caught it with (?:a|the) defender|between defenders or a defender right there)\b",
    "red-zone": r"\b(?:they (?:get|got) into the red zone|move into (?:the|that) red zone|now in the red zone|kick from inside the twenty)\b",
    "takeaway-points": r"\b(?:turns? (?:the|a) takeaway into points|turnover leads? to a touchdown|capitaliz\w+ on (?:the|that) turnover)\b",
    "bad-coverage": r"\b(?:blown coverage|defense (?:lost|loses|forgot about) (?:the|their) receiver|left him wide open|defense (?:missed|blew) (?:its|the|that) assignment)\b",
    "team-defense-holds": r"\b(?:defense (?:has|have) done (?:a|an) (?:good|great|nice) job|(?:defense|defensive unit) (?:is|has been) (?:really )?controlling|defense keeps (?:them|this offense) in check|shut down (?:their|this|that) offense)\b",
})

RESULT_LEADS.update({
    "repeat-rush-success": r"\b(?:keep giving him the ball|keep feeding him|keeps finding (?:a|the) hole|he's had a (?:good|great|strong) day running|he's looked (?:good|great) so far|success running the ball so far|having (?:a|another) (?:good|great|big) day on the ground)\b",
    "repeat-pass-success": r"\b(?:hitting (?:his|the) receivers (?:all day|today)|he's made (?:every|all the) throw|he's been throwing well|passing game (?:has|had) been (?:really )?good|they've done a great job through the air)\b",
    "repeat-receive-success": r"\b(?:he keeps getting open|pass him the ball all day|he's come through (?:big |for them )?(?:just about )?every time they(?:'ve| have) called his number|they(?:'ve| have) found him (?:again and again|all day)|good job getting open all day)\b",
    "multiple-drops": r"\b(?:drops today|another drop|keeps dropping|dropped (?:a lot|a couple|several)|he's been dropping)\b",
    "multiple-sacks": r"\b(?:another sack|all those sacks|keeps getting sacked|been under siege|keeps bringing him down)\b",
    "multiple-turnovers": r"\b(?:another takeaway|another interception|another fumble|all those interceptions|can't stop turning|turning it over again|turning the ball over too much)\b",
    "red-zone-touchdown": r"\b(?:found (?:his way|a lane) in from (?:down here|in close)|punch(?:es|ed) it in|powers his way in|this close to the end zone.*(?:he gets|got) it in)\b",
    "balanced-drive": r"\b(?:mix(?:ing|ed) up the run and (?:the |)pass|good mix of run and (?:the |)pass|effective both on the ground and through the air|they've (?:been )?able to both run and pass)\b",
})

TACTICS = {
    "rush": r"\b(?:run(?:ning)? (?:the ball|game|it)|keep (?:it|the ball) on the ground|establish (?:the )?run|(?:handoff|hand it off)|give (?:him|the back) the ball|pound (?:it|the ball))\b",
    "pass": r"\b(?:go to the air|put (?:it|the ball) up|throw(?:ing)? (?:the ball|it|on)|a pass(?:ing)? (?:play|situation)|(?:passing|passing game))\b",
    "punt": r"\bpunt(?:ing)?(?: it away| the ball| team)?\b",
    "field-goal": r"\b(?:field goal|send (?:out )?the kicker|try (?:the|a) kick)\b",
    "two-point": r"\b(?:go(?:ing)? for two|two[- ]point (?:try|conversion)|try for two)\b",
    "onside": r"\bonsides?(?: kick)?\b",
    "go-fourth": r"\b(?:go(?:ing)? for it|go for this)\b",
    "clock-milk": r"\b(?:milk|run out|kill|burn|drain|take time off|keep (?:the clock|it) running|chew up) (?:the )?(?:game )?clock\b|\brun (?:down|out) the clock\b",
    "clock-hurry": r"\b(?:hurry up|hurry-up|speed things up|get to the line (?:quickly|fast)|stop the clock|clock (?:is running|winding down)|running out of time|time is (?:a factor|short)|have to hurry|need to hurry)\b",
    "timeout": r"\btime ?out(?:s)?\b",
    "red-zone": r"\bred zone\b",
    "goal-line": r"\b(?:down (?:here )?(?:near|at|on) the goal line|this close to the goal line|near the end zone|inside the five)\b",
    "backed-up": r"\b(?:backed up|own end zone|deep in (?:their|his) own territory)\b",
    "field-goal-range": r"\b(?:field goal range|range for (?:a|the) field goal)\b",
    "driving": r"\b(?:moving the ball|put(?:ting)? together (?:a|this|that) drive|on (?:this|the) drive|put (?:a|this) drive together)\b",
}
TACTICS.update({
    "rush": TACTICS["rush"] + r"|\b(?:just run it|would run it|go straight ahead|give it to the back|power their way in|keep feeding him|establish the ground game|call (?:another|a) run|can (?:still |either )?run it)\b",
    "pass": TACTICS["pass"] + r"|\b(?:they'll (?:probably )?throw|try one long throw|throw one deep|may need to throw|make the throw|pass to get the first|have to pass|call (?:another|a) pass|take a shot downfield)\b",
    "clock-hurry": TACTICS["clock-hurry"] + r"|\b(?:not much time left|time's running|running out of clock|short on time|game clock (?:says|is running)|play quickly|watch the clock|need to get out of bounds|need to manage the clock)\b",
    "clock-milk": TACTICS["clock-milk"] + r"|\b(?:use up the clock|run out (?:the rest of |most of )?the time|let the clock (?:run|tick)|time off the clock|make (?:him|them) use a timeout)\b",
    "goal-line": TACTICS["goal-line"] + r"|\b(?:this close to scoring|to punch it in|need (?:to|get it) in for the score|short of the goal line|only a little way to the end zone)\b",
    "short-yardage": r"\b(?:short yardage|need (?:just |only )?(?:a|one) yard|only a yard|only (?:have to|need to) get a little|a little bit to go)\b",
    "long-yardage": r"\b(?:long yardage|a lot of ground to make up|got a long way to go|(?:quite|awfully) a long way to go)\b",
    "crowd-close": r"\b(?:close game and a big play|close game late|game that could go (?:either|both) way)\b",
    "protect-lead": r"\b(?:protect (?:this|the|their) lead|with (?:this|the|their) lead|try to hold the lead)\b",
    "chase": r"\b(?:get back (?:into|in) (?:it|this game)|playing catch.up|got to make (?:this|the) deficit|make up (?:the|this) deficit)\b",
    "tied-late": r"\b(?:tie game|tied up)\b[^.]{0,40}\b(?:not much time|clock winding down|late|end of the game)\b",
})

TACTICS.update({
    "close": r"\b(?:anyone's game|up for grabs|this game is far from over|going back and forth|no one has (?:really |ever )?taken control)\b",
    "drive-chance": r"\b(?:put this game out of reach|chance to add to their lead|can they put (?:this|the) game away|chance to put it away|can extend the lead)\b",
    "first-half": r"\b(?:before they go to (?:the|the locker room)|before halftime|before the half|time before the break)\b",
    "short-yardage": TACTICS["short-yardage"] + r"|\b(?:only a little to go|small gain to keep the drive|a yard or less|need a yard)\b",
    "late-game": r"\b(?:last chance|down to their last chance|make or break situation|this late in the game|could be their last drive|time for just one (?:last|more))\b",
    "field-goal-range": TACTICS["field-goal-range"] + r"|\b(?:close enough to kick|in range for (?:a|the) kick)\b",
    "soft-defense": r"\b(?:play (?:too |it )?soft|prevent defense|leave everything underneath|don't give up a big play|keep the ball in front)\b",
})

DETAILS = {
    "run-inside": r"\b(?:up the middle|run inside|inside run|between the tackles|off (?:the )?(?:guard|center))\b",
    "run-outside": r"\b(?:outside run|run outside|around the (?:end|corner|edge)|stretch (?:the defense|play))\b",
    "power": r"\b(?:power (?:run|play)|power their way|pound it in|(?:ran|run) with power)\b",
    "draw": r"\b(?:draw play|quarterback draw|run(?:ning)? a draw|on the draw)\b",
    "counter": r"\bcounter (?:play|run)\b",
    "toss": r"\b(?:takes? (?:the|a) pitch|(?:pitch|toss)(?:es)? it|toss play|pitch play)\b",
    "screen": r"\b(?:screen (?:pass|play)|throw (?:the|a) screen|on (?:the|a) screen)\b",
    "play-action": r"\b(?:play action|play-action|fake handoff|fakes? the handoff|sold (?:the|that) fake)\b",
    "deep-pass": r"\b(?:deep (?:pass|ball|throw|route)|throw (?:it )?deep|going deep|long ball|go deep|downfield shot)\b",
    "short-pass": r"\b(?:short (?:pass|route|throw)|checkdown|check-down|dump it off|underneath (?:pass|route|throw))\b",
    "rolling": r"\b(?:roll(?:s|ed|ing)? out|outside (?:of )?the pocket|left the pocket|rollout)\b",
    "man": r"\b(?:man.to.man|man coverage|single coverage|one.on.one coverage)\b",
    "zone": r"\bzone (?:defense|coverage|look)\b",
    "pressure": r"\b(?:under pressure|faced pressure|forced (?:him|the quarterback) to throw|pressure (?:on|gets|got)|had to (?:hurry|rush) (?:it|the throw)|rushed (?:him|the throw))\b",
    "blitz": r"\b(?:blitz\w*|sent (?:extra|five|six) (?:rushers|guys))\b",
    "protected": r"\b(?:great protection|good protection|time (?:in the pocket|to throw|to find a receiver)|gave him plenty of time|picked up the blitz)\b",
    "broken-tackle": r"\b(?:broke|breaks?|broken|break) (?:a|the|that|some) tackles?|\b(?:shed|shrugged off|ran through) (?:the|a) tackle\b",
    "missed-tackle": r"\b(?:missed tackles?|misses? (?:the|a) tackle)\b",
    "hit": r"\b(?:big hit|hard hit|laid (?:a|the) hit|really hit him|big collision)\b",
    "yards-after": r"\b(?:yards? (?:after (?:the catch|contact))|(?:run|ran) after (?:the|that) catch|extra yards? after)\b",
    "out-of-bounds": r"\b(?:out of bounds|out-of-bounds|stops? the clock (?:by|when) going out)\b",
    "middle": r"\b(?:over the middle|across the middle)\b",
    "left": r"\b(?:to the left|left side|left sideline|runs? left|around left)\b",
    "right": r"\b(?:to the right|right side|right sideline|runs? right|around right)\b",
    "turnover": r"\b(?:turns? it over|gave (?:the ball|it) away|takeaway|turnover|change of possession)\b",
    "recover-defense": r"\b(?:defense (?:recovered|recovers|comes up with)|(?:recovered|recovery) by the defense)\b",
    "recover-offense": r"\b(?:offense (?:recovered|recovers|comes up with)|(?:recovered|recovery) by the offense)\b",
    "field-goal": r"\bfield goal\b",
    "extra-point": r"\b(?:extra point|point.after)\b",
    "two-point": r"\btwo.point\b",
    "punt-play": r"\bpunt(?: team| coverage| return|er)?\b",
    "kickoff": r"\bkickoff\b",
    "onside": r"\bonsides?(?: kick)?\b",
    "red-zone": r"\b(?:red zone|inside the twenty)\b",
    "goal-line": r"\b(?:near the goal line|goal line stand|this close to the goal line|down here (?:at|near) the goal line)\b",
    "own-territory": r"\b(?:own territory|their end of the field)\b",
    "other-territory": r"\b(?:opponent's territory|opposing territory|the other team's territory)\b",
    "field-goal-range": r"\b(?:in|into|within) (?:field goal|scoring) range\b",
    "drive-moving": r"\b(?:moving the ball|move the ball (?:well|easily)|putting together (?:a|this) (?:good |nice )?drive|one first down after another|this drive (?:has|is))\b",
    "drive-stalled": r"\b(?:couldn't get anything going|unable to get anything going|didn't do much|nothing going on that (?:drive|series)|drive (?:stalled|goes nowhere))\b",
    "late-half": r"\b(?:before (?:the|half) ?(?:half|time)|late in the (?:first half|second quarter)|(?:last|final) two minutes before the half)\b",
    "late-game": r"\b(?:late in the game|clock winding down|time running out|game on the line|last chance|final drive|this late (?:in|into) the (?:game|fourth))\b",
    "close": r"\b(?:one[ -]score game|one possession game|close game|tight game|anyone's game)\b",
    "two-scores": r"\b(?:two[ -]score game|two[ -]possession game|up by two scores|ahead by two scores|two touchdowns (?:ahead|behind))\b",
    "ahead": r"\b(?:add to (?:the|their) lead|protect (?:a|the|their) lead|extend (?:a|the|their) lead|(?:already|still) (?:up|ahead) by|playing with (?:a|the) lead)\b",
    "behind": r"\b(?:cut (?:into|down) the (?:lead|deficit)|playing from behind|(?:team|offense) trails?|trailing (?:by|team)|get back in (?:it|the game)|catch-up)\b",
    "tie": r"\b(?:game is tied|score is tied|we're tied|all tied|tied (?:at|up)|ties it up)\b",
    "takes-lead": r"\b(?:takes? the lead|go(?:es)? ahead|puts? them (?:ahead|in front)|grab(?:s)? the lead)\b",
    "no-timeouts": r"\b(?:out of timeouts|no timeouts|don't have a timeout)\b",
    "previous-interception": r"\b(?:after (?:the|an) interception|right back with a bad throw)\b",
    "previous-turnover": r"\b(?:off (?:that|the|a) turnover|drive which began|takeaway earlier|following the fumble)\b",
    "early-game": r"\b(?:early in (?:this|the) game|early in the first quarter|great start to (?:a|the) game)\b",
    "early-drive": r"\b(?:opening drive|first possession)\b",
    "specific-contact": r"\b(?:put (?:his|a) helmet|drove (?:his|the) shoulder|snagged his wrist|went for his legs)\b",
    "multiple-drops": r"\b(?:drops today|a lot of drops|another drop|keeps dropping)\b",
    "multiple-turnovers": r"\b(?:all those interceptions|fumble so many times|keeps turning|turnover after turnover|another takeaway|another interception|another fumble)\b",
    "multiple-sacks": r"\b(?:another sack|all those sacks|keeps getting sacked|keeps bringing him down)\b",
    "feet-plural": r"\b(?:both|two) feet (?:down|in)|\b(?:both|two) feet down in bounds\b",
    "pass-interference": r"\b(?:pass interference|got there too early)\b",
    "offside": r"\b(?:offside|offsides|jumped early)\b",
    "holding": r"\b(?:holding call|flagged for holding|penalty for holding)\b",
    "safety-score": r"\b(?:gives (?:a|the) safety|results in a safety|for a safety)\b",
    "poss-change": r"\b(?:they'll take over|other team gets it|give the ball back|get the ball back)\b",
    "can-tie-three": r"\b(?:a field goal (?:would|will) tie|kick to tie|kick (?:it|here) to tie)\b",
    "team-offense-ahead": r"\b(?:they already lead|team with the lead|offense (?:is|was|were) ahead|with the lead)\b",
    "late-field-goal": r"\b(?:last (?:second|play) field goal|last second kick|win it with a field goal)\b",
    "timeouts-called": r"\b(?:called|takes?|took|charged|wasted|used) (?:a|the|his|their) time ?out\b",
    "timeouts": r"\b(?:time outs?|timeouts?) (?:to (?:burn|use)|remaining|left)\b",
}
MATCH_FACTS = {
    "penalty-scoring-range": r"\b(?:penalty|infraction)\b.*\b(?:moves?|puts?|pushed?)\b.*\b(?:field goal|scoring) range\b",
    "penalty-first-down": r"\b(?:penalty|flag|infraction)\b.*\b(?:gives?|gets?|awarded|automatic)\b.*\bfirst down\b",
    "penalty-longer": r"\b(?:penalty|flag|infraction)\b.*\b(?:makes?|forces?|pushed|moves?)\b.*\b(?:longer|back|tougher)\b",
    "ice-timeout": r"\b(?:ice|iced|icing) (?:the|a|their) kicker|\btimeouts?\b.*\b(?:kicker|kick) (?:to wait|off his rhythm|think about)\b",
    "clock-out": r"\b(?:clock (?:has |is |was )?(?:stopped|stops)|stops the clock)\b.*\bout of bounds|\bout of bounds\b.*\b(?:stop|stops|stopped) the clock\b",
    "last-play-half": r"\b(?:last play of (?:the half|the second quarter)|last shot before (?:the half|halftime)|time for one more play before halftime)\b",
    "last-play-game": r"\b(?:last play of (?:the game|regulation)|one last (?:heave|throw|play|shot)|time for just one (?:last|more) play)\b",
    "no-score": r"\b(?:no points (?:on|from) (?:the|that) drive|came away empty|empty handed on (?:the|that) drive)\b",
    "defense-score": r"\b(?:points by (?:the|their) defense|defense (?:gets|got|scored) the (?:points|touchdown)|defense does the scoring|pick[ -]six)\b",
    "two-point-made": r"\b(?:converted|converts|makes|got|gets|comes up with) (?:the|a|that) two[ -]point|\bthe (?:two.point )?conversion (?:works|is good)\b",
    "two-point-failed": r"\b(?:fails? to convert|didn't get it|didn't get in|couldn't convert|come up short)\b.*(?:go for two|two[ -]point)|\bgo for two\b.*\b(?:don't get it|don't get in|come up short)\b",
    "short-try": r"\b(?:inside the five|right down by the goal|on the goal line)\b",
    "opens-half": r"\b(?:to start the second half|opening (?:kick|possession) of the second half|start this half as well)\b",
    "opens-game": r"\b(?:opening kickoff|opening possession of the game|very first play of the game)\b",
    "score-before-half": r"\b(?:score|kick|touchdown|points)\b.*\b(?:right|just) before (?:the half|halftime)\b",
    "score-late-lead": r"\b(?:took|takes|gives? them) the lead\b.*\b(?:late in the|time running out|seconds left)\b",
    "score-extends": r"\b(?:added|adds) to (?:their|the) lead|\bextends? (?:their|the) lead\b",
    "two-scores-back": r"\b(?:down|behind|trailing) (?:by )?two[ -](?:scores|possessions)\b",
    "one-score-back": r"\b(?:down|behind|trailing) (?:by )?one[ -](?:score|possession)\b",
    "defense-three-and-out": r"\b(?:defense|punt team)\b.*\bthree[ -]and[ -]out\b",
    "broadcast-replay": r"\b(?:take another look|watch the replay|let's see that again)\b",
    "quarter-end": r"\b(?:end of the quarter|that ends the quarter|after three quarters|there goes the quarter)\b",
    "halftime": r"\b(?:going into halftime|at the half|at halftime|head (?:to|into) the locker room)\b",
    "game-final": r"\b(?:as this game ends|that's the ballgame|that's it for this game)\b",
    "wet-grip": r"\b(?:wet ball|wet field|ball (?:could|can|might) be slippery|slips? out of (?:the|his) hand.*(?:rain|wet))\b",
    "windy": r"\b(?:wind|windy|gust\w*)\b",
    "wind-head": r"\b(?:kicking against the wind|wind blowing (?:against|right at|in the face)|into (?:a|the) (?:strong |stiff )?wind)\b",
    "wind-tail": r"\b(?:wind at (?:his|their) back|wind behind (?:him|them)|downwind)\b",
    "rain": r"\b(?:raining|rainy|rain|pouring)\b",
    "snow": r"\b(?:snow|snowing|snowy|snowfall)\b",
    "cold": r"\b(?:cold out|cold weather|freezing temperatures)\b",
}

# Physical reads, officiated outcomes and series history. A take can require several.
PLAY_DETAILS = {
    "completion-stopped": r"\b(?:allowed|gave up) (?:the|a) (?:catch|completion)\b.*\b(?:makes?|made|got there to make) the tackle|\b(?:made|makes) the tackle (?:immediately|right away|as soon as) (?:after|on|as)\b",
    "red-zone-pass": r"\b(?:type|kind) of pass\b.*\bred zone|\bpass\b.*\bthis close to scoring\b",
    "points-after-mix": r"\b(?:mixed (?:it|things) up|kept (?:them|the defense) off balance)\b.*\b(?:scor\w*|points)\b",
    "block-drove-run": r"\b(?:good|great) (?:push|surge) (?:up front|by the offensive line)|\b(?:line|blockers) (?:knocked|pushed) (?:them|the defense) (?:back|off the ball)|\b(?:opened|opens) up (?:a|the) (?:nice|big|huge) (?:hole|lane) for (?:him|the back)\b",
    "throw-from-boot": r"\b(?:rolled|rolls) (?:out|away) (?:and|then|to) (?:find|throw|deliver|hit)|\b(?:bootleg|falling away|on the move)\b.*\b(?:threw|throws|found|finds)\b",
    "kept-it-himself": r"\b(?:decided|decides) to (?:keep it|do it himself)|\b(?:quarterback|he) (?:kept|keeps) it himself|\b(?:tucks?|tucked) it (?:in |away )?(?:and|to) (?:run|head|take off)\b",
    "blocked-kick-front": r"\b(?:collapse|great push|got through) (?:of |from |by )?(?:the |that )?(?:front|line)\b.*\b(?:for the block|blocked (?:it|the kick))\b",
    "sack-fumble": r"\b(?:gets?|got|getting) to (?:the|their) quarterback\b.*\b(?:force|forced|knock|knocked) (?:the ball|it) (?:loose|out)\b",
    "run-got-free": r"\b(?:runner|back|ball carrier)\b.*\b(?:bounced|bounces|broke|breaks) off (?:a|the|that) tackle|\b(?:bounce|bounces|bounced) off a tackle and keep going\b",
    "sideline-stop": r"\b(?:pushes?|pushed|hit|forces?|forced) (?:him|the runner|the receiver) (?:right |straight )?(?:to the sideline|out of bounds)\b",
    "first-series": r"\b(?:first|opening) (?:series|drive) of the game\b",
    "pass-pressure": r"\b(?:defense (?:was |is )?coming after (?:him|the quarterback)|had a man in his face|never had (?:a chance|time) to (?:set|throw|look)|forced (?:him|the quarterback) to (?:get rid of|rush)|under (?:some |a lot of |heavy |immediate )?pressure)\b",
    "pass-protected": r"\b(?:all (?:the |that )?time in the world|had time (?:back there|in the pocket|to look|to go through)|(?:offensive )?line did a (?:great|good|nice) job of (?:giving|protecting)|clean pocket|time to go through (?:all )?his (?:reads|progressions))\b",
    "throw-missed": r"\b(?:missed (?:on|with) the throw|pass sailed|let the (?:pass|ball) sail|threw (?:it |that one )?(?:behind|over the head)|just couldn't place (?:it|the ball)|(?:pass|throw) got away from (?:the quarterback|him)|couldn't (?:get|put) the ball (?:where|on))\b",
    "deep-pass": r"\b(?:went (?:long|deep|for it all)|(?:went|took|takes) a shot downfield|(?:throw|pass) (?:way )?down (?:the )?field|put it up deep|threw it deep|looked deep)\b",
    "short-pass": r"\b(?:dump(?:ed|s) it off|checked it down|short underneath pass|took the short throw|(?:little|short) dump[- ]off)\b",
    "man": r"\b(?:read (?:the )?(?:single|man) coverage|against man(?: to man)? coverage|receiver (?:beat|beats) his man)\b",
    "zone": r"\b(?:hole in (?:the|that) zone|found (?:a|the) (?:soft spot|seam) in the zone|settled in (?:the|a) zone|read the zone|recogniz\w* the zone coverage)\b",
    "blitz": r"\b(?:blitz (?:came|comes|got|was|did|didn't)|(?:defense|they) (?:brought|sent|turned up) (?:a|the) blitz|brought (?:some |a few )?extra (?:guys|rushers)|brought pressure|coming on (?:the|a) blitz)\b",
    "catch-open": r"\b(?:he was (?:so|that|completely) open|receiver was (?:wide|standing) open|nobody within \w+ yards of him|all alone out there)\b",
    "catch-contested": r"\b(?:made|makes) (?:that|the) catch (?:with|despite) (?:a defender|contact)|\b(?:held|holds) on (?:through|despite) (?:the hit|contact)\b",
    "quick-release": r"\b(?:got|gets) (?:it|the ball) out (?:of his hands )?(?:quickly|quick)|\b(?:quick release|quick to get rid of it)\b",
    "yards-after": r"\b(?:yards? after (?:the )?(?:catch|contact)|turned a short (?:pass|catch) into|(?:got|gets|picks? up) (?:a few |some )?extra yards? after the catch)\b",
    "short-field": r"\b(?:get(?:s|ting)? the ball (?:right )?back with|give(?:s|gave|giving)? (?:the offense|them) (?:a|that))\s+(?:a )?short field\b|\b(?:start|work) with a short field\b",
    "downed-punt": r"\b(?:downed (?:the|that) punt|punt (?:is |was )?downed|(?:punt|kicking) team (?:downed|downs) it)\b",
    "muffed-kick": r"\b(?:muff(?:s|ed)? (?:the|that) (?:punt|kick|return)|(?:muff|muffed) on (?:the|that) (?:punt|kick|return))\b",
    "two-point-made": r"\b(?:get|got|gets|picked up|successful on) (?:both points|the two points|their two[ -]point try|the conversion for two)\b",
    "pass-score": r"\b(?:finding|found|finds|hit|hits) (?:his|the) (?:target|receiver) for (?:a|the) (?:\w+ quarter )?score\b",
    "ruled-score": r"\b(?:get(?:s)?|got|takes?|took|runs?|ran) (?:it|himself|his way) all the way (?:in|to the end zone)|\b(?:gets?|got) in (?:there )?for the score\b",
    "clutch-stop": r"\b(?:defense|defensive unit) (?:came up|comes up|stood up) (?:here |there )?when they (?:needed|had) to|\b(?:big|huge) stop (?:at this point|this late)\b",
    "drive-chains": r"\b(?:first down after first down|(?:picked up|put together|strung together) (?:some|a few|several) first downs|(?:keeps?|kept) (?:moving the chains|picking up first downs))\b",
    "third-down-success": r"\b(?:consistently convert\w* on third down|consistent success on third down|having success on third down|converting on third down (?:all|most of) (?:the time|this game))\b",
    "turnover-short-field": r"\b(?:turnover|takeaway|interception|fumble)\b.*\b(?:short field|great field position)\b",
    "first-score-team": r"\b(?:their first (?:points|score) of the (?:game|day)|finally (?:gets?|got) on the (?:board|scoreboard)|first time (?:they(?:'ve| have) scored|on the board))\b",
    "return-yardage": r"\b(?:(?:picks?|picked) his way through the (?:kick |punt )?coverage|found (?:a|the) seam (?:on|in) (?:the|that) return|great job (?:on|with) the return)\b",
    "escaped-tackle": r"\b(?:gets?|got) away from the would[ -]be tackler|\b(?:makes?|made) (?:the|a) tackler miss|\b(?:got|gets) away from (?:the|a) tackle\b",
    "secured-drop": r"\b(?:has|needs|had) to (?:make|hold on to) (?:that catch|that one|that ball)|\b(?:catch|ball) (?:went|goes) right through his hands\b",
}

DECISIONS = {
    "short-yardage-rush": r"\bknock (?:them|the defense) off the line\b.*\b(?:first down|pick up the yard)\b",
    "red-zone-stop": r"\b(?:defense|defenders|backers)\b.*\b(?:keep (?:them|the offense) out of the end zone|(?:nobody|anyone) getting open in the end zone|end to this potential touchdown drive)\b",
    "clock-sideline": r"\b(?:work|use|get (?:to|towards?)) the sidelines?\b.*\bclock\b|\b(?:whoever|if (?:he|they)) (?:makes?|gets?) (?:the|a) catch\b.*\bget out of bounds\b",
    "must-convert": r"\b(?:down to their last play|this (?:is|could be) their last chance)\b.*\b(?:first down|yardage|fourth)\b|\bfourth and \w+\b.*\b(?:down to their last play|out of chances)\b",
    "score-to-close": r"\b(?:get (?:back |right back )?within|close to within) (?:a touchdown|one score)\b",
    "drive-to-win": r"\b(?:put together|have|start) a last[ -]minute drive\b.*\b(?:come away with a win|win (?:it|the game))\b",
    "first-points": r"\b(?:put some points (?:up )?on the board|score here)\b.*\b(?:avoid being|keep from being) shut out\b",
    "field-goal-position": r"\b(?:make (?:the|an) upcoming kick a little shorter|get (?:their|the) kicker a little closer)\b",
    "late-half": r"\b(?:time (?:for|before|left).*before (?:half ?time|the half)|points? before (?:half ?time|the half)|(?:going|go) into the half (?:ahead|with the lead)|momentum going into the half)\b",
    "clock-hurry": r"\b(?:move (?:the ball |down the field )?(?:fast|quickly)|score (?:fast|quickly)|do it (?:fast|quickly|in a hurry)|time to work with here is short)\b",
    "clock-kneel": r"\b(?:kneel(?:ing)? (?:it |the ball )?down|take (?:a|the) knee|victory formation)\b",
    "settle-tie": r"\b(?:play(?:ing)? it safe|run (?:down|out) the clock)\b.*\b(?:overtime|extra period)\b",
    "need-touchdown": r"\b(?:field goal (?:won't|wouldn't|does (?:them )?no good|isn't going to get it done)|need(?:s)? (?:six|a touchdown) (?:here|to (?:tie|win)))\b",
    "goal-line": r"\b(?:overpower (?:him|them|the defense) into the end zone|mismatch (?:on|against) (?:the |this )?defense\b.*\b(?:for (?:the|a) score|down there)|this close (?:to scoring|to the goal line|in))\b",
    "near-scoring-range": r"\b(?:this close to field goal range|on the edge of field goal range|few more yards (?:to get|from) (?:him |them )?(?:in|into) field goal range)\b",
    "range-go-fourth": r"\b(?:should (?:probably )?kick (?:the|a) field goal|could try (?:a|the) field goal)\b.*\b(?:go(?:ing)? for it|going to go)\b",
    "next-kick": r"\b(?:kicker can (?:win it|tie it)|waiting for (?:the|his) kick|up to the kicker|kicker (?:needs|has) to make (?:this|it))\b",
    "chance-three": r"\b(?:get(?:s|ting)? (?:them|themselves) into field goal range|get(?:s|ting)? into position (?:for|to try) (?:a|the) field goal|set (?:up |their )?(?:the )?kicker (?:up |into position |in range ))\b",
    "punt": r"\b(?:punting unit|punting team|send (?:out |on )?the punt(?:ing)? team|put (?:in|out) the punter)\b",
    "kickoff": r"\b(?:kickoff team is lined up|ready to receive (?:the|this) kickoff|get set to (?:kick off|receive the kickoff))\b",
}


ACTORS = {
    "qb": r"\bquarterback\b",
    "rb": r"\b(?:running back|halfback|tailback|fullback|feature back|the back)\b",
    "te": r"\btight end\b",
    "wr": r"\b(?:wide receiver|wideout|wide out)\b",
    "lb": r"\blinebacker\b",
    "cb": r"\b(?:cornerback|corner back)\b",
    "s": r"\b(?:safety|safeties)(?: position| came| comes| was| is| went| bit| had| got| made)",
}
CARDINAL_WORDS = dict(zip(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(),
    range(20),
))
CARDINAL_WORDS.update(dict(zip(
    "twenty thirty forty fifty sixty seventy eighty ninety".split(), range(20, 100, 10),
)))
NUMBER = r"(?:\d+|(?:" + "|".join(CARDINAL_WORDS) + r")(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)"
DOWNS = {"first": 1, "second": 2, "third": 3, "fourth": 4}
GAME_NUMBERS = re.compile(
    rf"\b{NUMBER}\s*(?:-\s*)?(?:yards?|points?|catches|sacks|touchdowns|interceptions|receptions|"
    r"attempts|timeouts|minutes?|seconds?|scores|times|carries|field goals)\b", re.I
)


def number(token):
    if token.isdigit():
        return int(token)
    return sum(CARDINAL_WORDS[t] for t in re.split(r"[ -]+", token))


def confirmed_numbers(line, phase, facts):
    """Handle explicit game numbers we can verify, rejecting unbound ones."""
    for match in re.finditer(rf"\b(first|second|third|fourth) (?:and |down and )({NUMBER}|short|long|goal)\b", line):
        facts.add(f"down-{DOWNS[match[1]]}")
        distance = match[2]
        facts.add(f"distance-{distance if distance in {'short', 'long', 'goal'} else number(distance)}")
    for match in re.finditer(r"\b(?:on|it's|its|here on|this is|facing|now) (?:a |the )?(first|second|third|fourth) down\b", line):
        facts.add(f"down-{DOWNS[match[1]]}")
    for match in re.finditer(r"\b(first|second|third|fourth) quarter\b", line):
        facts.add(f"quarter-{DOWNS[match[1]]}")
    if re.search(r"\bfirst half\b|\bbefore half ?time\b", line):
        facts.add("first-half")
    if re.search(r"\bsecond half\b", line):
        facts.add("second-half")
    if "overtime" in line:
        facts.add("overtime")
    for match in GAME_NUMBERS.finditer(line):
        text = match[0]
        token = re.match(NUMBER, text)[0]
        n = number(token)
        if re.search(r"\b(?:one|two)[- ](?:score|possession) game", line) and "score" in text:
            continue
        if re.search(r"\b(?:field goal|extra point|touchdown)\b", line) and (
            (n == 3 and "points" in text and "field goal" in line)
            or (n == 6 and "points" in text and "touchdown" in line)
        ):
            continue
        context = line[max(0, match.start() - 32):match.start()]
        if "yard" in text and phase != "setup":
            after = line[match.end():match.end() + 28]
            stat = next((name for name, pattern in {
                "rush": r"^\s*(?:on the ground|rushing)",
                "pass": r"^\s*(?:through the air|passing)",
                "receiving": r"^\s*receiving",
            }.items() if re.search(pattern, after)), None)
            if stat and n <= 250:
                at_least = re.search(r"(?:over|more than|at least) $", context)
                facts.add(f"player-{stat}-yards-{'over-' if at_least else ''}{n}")
                continue
            if re.search(r"\b(?:gai\w*|pick\w* up|get|gets|got|picked up|positive)\b[^.]{0,14}$", context):
                facts.add(f"gain-{n}")
                continue
            if re.search(r"\b(?:los\w*|loss)\b[^.]{0,12}$", context):
                facts.add(f"gain-negative-{n}")
                continue
        if "miss" in line and "field-goal" in facts and ("misses" in text or "times" in text):
            facts.add(f"kicker-missed-{n}")
            continue
        if "attempts" in text and "field-goal" in facts:
            facts.add(f"kicker-attempted-{n}")
            continue
        if ("minute" in text or "second" in text) and n == 2 and "last two minutes" in line:
            if "quarter" not in line and "half" not in line:
                facts.add("late-game")
            else:
                facts.add("under-two")
            continue
        return False
    return True


def topics(row, entry):
    text = row["text"]
    line = re.sub(r"\s+", " ", text.lower().replace("’", "'")).strip().rstrip(" .!")
    if (len(line.split()) < 7 or row["seconds"] > 13.0 or row.get("durationOutlier")
            or UNSUPPORTED.search(line) or INCOMPLETE.search(line)):
        return []
    # Text retained in the archive may include names or vocatives specific to another booth.
    if re.search(r"\b[A-Z][a-z]+ [A-Z][a-z]+\b", text) or re.search(r"\b(?:al|john|pat|dan)\b", line):
        return []

    window = entry["window"]
    phase = "replay" if REPLAY.search(line) or window == "replay" else "setup" if (
        window == "before_snap" and not OUTCOME.search(line)
    ) else "result"
    if phase != "replay" and window == "before_snap" and SETUP.search(line):
        phase = "setup"
    # A pure strategy phrase has to stay ahead of the play, even if the archive used an
    # interchangeable window for the clip. A pure result stays behind the whistle.
    if phase != "replay" and SETUP.search(line) and not OUTCOME.search(line):
        phase = "setup"
    # An actual clock, possession, or down isn't inferred from the source family's label.
    if phase == "result" and window == "analysis" and not OUTCOME.search(line):
        if re.search(r"\b(?:this is where|they need to|they have to|don't be surprised|they can still)\b", line):
            phase = "setup"
    if phase == "result" and re.search(r"\b(?:they'll|they (?:have|need|want) to|here's the decision|they gotta)\b", line) and not OUTCOME.search(line):
        phase = "setup"
    extension = DECISIONS if phase == "setup" else PLAY_DETAILS
    rules = TACTICS if phase == "setup" else RESULT_LEADS
    facts = {fact for fact, pattern in [*rules.items(), *extension.items()] if re.search(pattern, line)}
    special = {fact for fact, pattern in MATCH_FACTS.items() if re.search(pattern, line)}
    weather = special & {"rain", "snow", "cold", "windy", "wind-head", "wind-tail", "wet-grip"}
    if not facts and not special:
        return []
    if "weather" in line and not weather:
        return []
    if weather and not facts and phase == "result":
        phase = "setup"
    facts.update(special)
    if special & {"quarter-end", "halftime", "game-final"} and not OUTCOME.search(line):
        phase = "period"

    # Avoid counting historical, comparative, negated or hypothetical outcomes as settled facts.
    if phase != "setup" and re.search(
        r"\b(?:nearly|almost|should have|would have|could have (?:been|gone)|came close|"
        r"last (?:time|drive|play)|earlier (?:today|in the game)|in a row|(?:never|didn't|did not) (?:get|make) "
        r"(?:the|a) (?:touchdown|interception|sack)|the last (?:one|play))\b", line
    ):
        return []
    if phase == "setup" and re.search(
        r"\b(?:last (?:time|drive)|again|has been|all day|so far|earlier|a couple of|"
        r"time in (?:the|his) pocket|answered|after (?:the|that) (?:turnover|interception|fumble|score))\b", line
    ):
        return []

    facts.update(fact for fact, pattern in DETAILS.items() if re.search(pattern, line))
    if phase != "setup":
        if re.search(r"\b(?:touchdown|scores? for six|gets? in for (?:a|the) score)\b", line):
            facts.add("touchdown")
        if re.search(r"\b(?:scored|scores?|scoring)\b", line) and not facts.intersection({"touchdown", "kick-made"}):
            facts.add("scored")
        if "first down" in line and not facts.intersection({"short", "drive-moving", "down-1", "penalty-first-down"}):
            if re.search(r"\b(?:didn't|wasn't|weren't)\b", line):
                facts.add("short")
            elif not re.search(r"\b(?:wanted|trying|needed|had to)\b", line):
                facts.add("conversion")
        if re.search(r"\b(?:good job|great job|excellent effort)\b", line) and not (facts & RESULT_LEADS.keys()):
            return []
    else:
        if re.search(r"\b(?:called|taken|took|wasted|good|used) (?:a|the|their|that) time ?out\b", line):
            facts.add("timeouts-called")
        if re.search(r"\b(?:led|was ahead|are ahead|they lead|clinging to)\b", line):
            facts.add("ahead")
        if re.search(r"\b(?:are down|behind in|they trail|deficit)\b", line):
            facts.add("behind")
        if re.search(r"\b(?:already in|from here they are in) field goal range\b", line):
            facts.add("field-goal-range")
        if re.search(r"\b(?:failed|can't get|couldn't get|not enough|didn't get) (?:a|the|that) first\b", line):
            facts.add("previous-short")
        if re.search(r"\b(?:completion|running play|last pass|last throw)\b", line):
            if "run" in line:
                facts.add("previous-rush")
            elif "completion" in line:
                facts.add("previous-completion")
    ordinal = re.search(r"\b(?:his|their|the) (first|second|third|fourth|fifth) (?:of the game|sack|kick|attempt|miss|field goal|interception|touchdown|three pointer)", line)
    if ordinal:
        if phase == "setup" or "field-goal" not in facts:
            return []
        count = DOWNS.get(ordinal[1], 5)
        if "kick-made" in facts:
            facts.add(f"kicker-made-{count}")
        elif "kick-missed" in facts:
            facts.add(f"kicker-missed-{count}")
        else:
            return []

    if phase == "setup":
        # Do not present a discussed option as the unit actually on the field.
        if ("field-goal" in facts and re.search(r"\b(?:instead of|rather than|don't think they should|shouldn't)\b", line)
                and re.search(r"\b(?:kick|field goal)\b", line)):
            return []
        if re.search(r"\b(?:they (?:love|always)|he (?:likes|loves)|their go-to|historically)\b", line):
            return []
        if re.search(r"\b(?:just|slightly|a bit) over a minute\b", line):
            facts.add("just-over-minute")
        if re.search(r"\b(?:less than|under) a minute\b", line):
            facts.add("under-minute")
        if re.search(r"\b(?:makes?|made|gets?) (?:the catch|a catch)|\bthe completion\b", line):
            facts.add("previous-completion")
        if re.search(r"\b(?:just wasted|last timeout|previous two|another debacle)\b", line):
            return []
    if phase != "setup" and ("review" in line or re.search(r"\b(?:couldn't believe|if it did|if it was|for a change)\b", line)):
        return []
    if "rush" in facts and "time off the clock" in line:
        facts.update(("late-game", "ahead"))
    if "good coverage" in line and "sack" in line and phase != "setup":
        facts.add("sack")
    if "take it all the way" in line or "takes it back for six" in line:
        if "interception" in facts:
            facts.update(("turnover", "touchdown"))
    if phase != "setup":
        facts.update(f"actor-{actor}" for actor, pattern in ACTORS.items() if re.search(pattern, line))
    if not confirmed_numbers(line, phase, facts):
        return []

    # A statement about a touchdown rush or catch is stronger than just “touchdown”.
    if "touchdown" in facts and re.search(r"\b(?:touchdown catch|touchdown pass|pass for the score)\b", line):
        facts.add("completion")
    if "touchdown" in facts and re.search(r"\b(?:touchdown run|ran it in|took the handoff)\b", line):
        facts.add("rush")
    if re.search(r"\b(?:three and out|three-and-out)\b", line):
        facts.add("three-out")
    if "catch-open" in facts and not facts & {"incomplete", "drop", "secured-drop", "throw-missed"}:
        facts.add("completion")
    if "catch-contested" in facts:
        facts.add("completion")
    if "takeaway-points" in facts:
        facts.update(("previous-turnover", "scored"))
    if "red-zone-touchdown" in facts:
        facts.update(("red-zone", "touchdown"))
    if "repeat-pass-success" in facts and re.search(r"\b(?:every|all the) throws?\b", line):
        facts.add("perfect-passing")
    if "artificial" in line or ("defense-win" in facts and re.search(r"\b(?:will result|going to result)\b", line)):
        return []
    if "bad-coverage" in facts:
        facts.update(("catch-open", "completion"))
    if "conversion" in facts and facts & {"two-point-made", "two-point-failed", "penalty-first-down"}:
        facts.remove("conversion")
    if "scored" in facts and facts & {"penalty-scoring-range", "penalty-longer", "penalty-first-down"}:
        facts.remove("scored")
    if "completion-stopped" in facts:
        facts.add("completion")
    if "red-zone-pass" in facts:
        facts.update(("completion", "red-zone"))
    if "kept-it-himself" in facts:
        facts.add("scramble")
    if "blocked-kick-front" in facts:
        facts.add("kick-blocked")
    if "short-yardage-rush" in facts:
        facts.update(("short-yardage", "rush"))
    if "clock-sideline" in facts:
        facts.discard("previous-completion")
        facts.add("clock-hurry")
    if "secured-drop" in facts:
        facts.update(("drop", "incomplete"))
    if "throw-missed" in facts:
        facts.add("incomplete")
    if "ruled-score" in facts:
        facts.add("touchdown")
    if "pass-score" in facts:
        facts.update(("completion", "touchdown"))
    if "muffed-kick" in facts:
        facts.add("kick-play")
    if "return-yardage" in facts:
        facts.add("kick-return")
    if "turnover-short-field" in facts:
        facts.add("turnover")
    if phase == "setup" and "range-go-fourth" in facts:
        facts.discard("field-goal")
        facts.add("go-fourth")
    if phase == "setup" and facts & {"need-touchdown", "near-scoring-range", "chance-three", "settle-tie"}:
        facts.discard("field-goal")
    if phase == "setup" and "next-kick" in facts:
        facts.add("field-goal")
    if "penalty-scoring-range" in facts:
        phase = "result"
        facts.update(("penalty", "field-goal-range"))
        facts.discard("field-goal")
    if "ice-timeout" in facts:
        phase = "setup"
        facts.discard("timeouts-called")
    if "takes-lead" in facts and phase == "setup":
        facts.remove("takes-lead")
        facts.add("can-take-lead")
    unavailable = {"specific-contact", "feet-plural", "multiple-drops"}
    if facts & unavailable or {"completion", "incomplete"} <= facts or {"ahead", "behind"} <= facts:
        return []
    if phase == "setup" and len(facts & {"field-goal", "punt", "go-fourth", "two-point", "onside"}) > 1:
        return []
    if phase != "setup" and facts & {"deep-pass", "short-pass", "blitz", "zone", "man", "quick-release"}:
        if re.search(r"\b(?:never (?:threw|throws?)|decided (?:not to|against)|without (?:a pass|throwing))\b", line):
            return []
    if phase != "setup" and facts & {"kick-made", "kick-missed", "kick-blocked"} and facts & {"completion", "rush", "scramble", "sack", "interception", "incomplete"}:
        return []
    return [f"ziggy.context.{phase}." + "+".join(sorted(facts))]
