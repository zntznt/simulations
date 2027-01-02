// Knowledge base content for the in-app concept guide.
//
// Plain data, loaded as a browser global (no build step). Each entry is one
// concept explained in a single paragraph. Copy follows AP style: figures for
// 10 and above, no serial comma, "%" with a numeral, spelled-out fractions.
//
// Fields:
//   id        slug used for deep-linking (node-<type> / conn-<type> match the
//             properties-panel "?" so a selected element opens its own article)
//   category  grouping label; categories appear in first-seen order
//   title     display name
//   keywords  extra search terms (synonyms not already in title/body)
//   body      one-paragraph explanation, rendered as plain text
const KB_ARTICLES = [
  // ── Nodes ──────────────────────────────────────────────────────────────────
  {
    id: 'node-pool', category: 'Nodes', title: 'Pool',
    keywords: 'container store stock stockpile amount hold resources',
    body: 'A pool is a container that stores a quantity of a resource. It is the '
      + 'most common building block: resources flow in from sources or other '
      + 'nodes and pile up until something draws them out. When several outgoing '
      + 'connections compete for a limited stock, the pool shares what it has '
      + 'fairly rather than letting the first connection drain everything. Give a '
      + 'pool a capacity to cap how much it can hold. The Starting amount field '
      + 'sets what the pool holds when the run begins, and Reset returns to it. '
      + 'During a run the field is relabeled Amount (live) and shows the current '
      + 'count; edits and the plus and minus buttons beside it nudge that live '
      + 'amount without changing the starting baseline. A pool never drops below zero, so model '
      + 'spending or loss by draining resources out, not by letting it go negative. '
      + 'Received and Sent count transfers during the labeled step or span. Net compares recorded balances, including edits and modifiers. '
      + 'A pool can receive and send one unit while Net stays zero. Received types describe arrivals, not what remains. '
      + 'Clicks between steps count in the next recorded span.',
  },
  {
    id: 'node-source', category: 'Nodes', title: 'Source',
    keywords: 'produce faucet generate spawn infinite unlimited limited stock',
    body: 'A source produces new resources and feeds them into the model. Think '
      + 'of it as a faucet. By default a source is unlimited and never runs dry, '
      + 'pushing resources out every step for as long as the simulation runs; how '
      + 'many it emits is set by the rate on its outgoing connection, not on the '
      + 'source itself. Switch '
      + 'on limited stock to give it a finite supply instead, and the source stops '
      + 'once that supply is spent. Each source emits resources in a single color, '
      + 'which downstream connections can filter on.',
  },
  {
    id: 'node-drain', category: 'Nodes', title: 'Drain',
    keywords: 'consume sink remove destroy spend loss decay output throughput',
    body: 'A drain consumes resources and removes them from the model permanently, '
      + 'the opposite of a source. Resources that reach a drain are gone for '
      + 'good, so drains are how you model spending, decay, loss or any sink that '
      + 'should not feed back into the system. A drain records how much it has '
      + 'consumed, a figure you can chart or read through a state connection to '
      + 'track total output over a run.',
  },
  {
    id: 'node-gate', category: 'Nodes', title: 'Gate',
    keywords: 'split route distribute weight deterministic probabilistic random branch bag shuffle deck priority overflow criteria least filled load balance rubber band',
    body: 'A gate passes incoming resources straight out to its outputs rather '
      + 'than accumulating them, holding at most one step of inflow in transit. '
      + 'Each outgoing connection carries a weight, and what the gate does with '
      + 'those weights depends on its routing mode. There are six. In split '
      + 'mode the weights are normalized against their sum, so weights of three '
      + 'and one send three-quarters of the flow one way and one-quarter the '
      + 'other, and weights of 70, 22, 7 and 1 split it into 70%, 22%, 7% and 1%. '
      + 'Units are whole, so a share that rounds to nothing this step is carried '
      + 'to the next: one unit a step split 1:1 alternates between the outputs. '
      + 'In random mode the gate sends each whole unit to a single output chosen '
      + 'at random, higher weights more likely to win and a weight of zero never '
      + 'chosen; over many units the shares converge on the same percentages. In '
      + 'all mode the weights are not shares at all: every output takes its own '
      + 'weight in units each step, so weights of three and one send three units '
      + 'down one branch and one down the other, independently. If the gate does '
      + 'not hold enough to satisfy every output, the ones it reaches first are '
      + 'served and the remainder stays put until the next step. Bag mode puts '
      + 'tickets per output in a bag, in the ratio of the weights (0.25 and 0.75 '
      + 'deal one and three), and draws them without '
      + 'replacement, refilling when empty: weights of one and three send exactly '
      + 'one unit in every four down the first branch, at an unpredictable place in '
      + 'each cycle, like a shuffled loot table with a guarantee. Priority mode '
      + 'fills the highest-weight output first and overflows to the next when it is '
      + 'full: inventory first, then the stash, then sell. With a weight formula '
      + 'such as rare == 1 ? 2 : 0 the order becomes a criterion. Least filled mode '
      + 'sends each unit to the output whose target holds the least, so targets '
      + 'level up, as when a catch-up item goes to the player who is behind; '
      + 'there a weight only switches an output on or off and breaks ties. A weight can be '
      + 'a fixed number or a formula over diagram '
      + 'variables, just like a connection rate. A formula weight is re-evaluated '
      + 'each step, so the split can shift as the run unfolds. Route more flow down '
      + 'the hard branch as difficulty climbs, for example. Switch a gate output '
      + 'between a fixed weight and a formula in its properties panel. '
      + 'In bag mode a formula is read each time the bag refills. While a '
      + 'split or random gate runs, its panel shows the share each output got '
      + 'over the share it is set to get: 20/50%.',
  },
  {
    id: 'node-converter', category: 'Nodes', title: 'Converter',
    keywords: 'convert craft refine recipe transform input output exchange multi ingredient throughput batches per step limit',
    body: 'A converter turns one or more resource types into one or more outputs, '
      + 'consuming a fixed amount each conversion. In single-input mode the '
      + '"consumes" number sets how many held resources of any color are used per '
      + 'conversion and every output fires in the converter\'s output color. For crafting '
      + 'recipes that require specific resource types (2 wood and 1 stone to make a '
      + 'building, for example), click "Add multi-ingredient recipe" to switch to recipe '
      + 'mode: define each ingredient with its color and amount, and the converter only '
      + 'fires when it holds all of them simultaneously. Each outgoing connection can '
      + 'produce a different color by setting its Output color in the connection '
      + 'properties panel, making one converter capable of yielding multiple distinct '
      + 'output types in a single conversion. Anything left over that cannot complete a '
      + 'full conversion stays put until enough arrives. '
      + 'An output with no color of its own uses the converter’s. Allow partial sends what fits '
      + 'and consumes the inputs if any output moves. Complete batch keeps the inputs unless '
      + 'all requested outputs fit together. Wires to the same destination share its room. '
      + 'A zero rate needs no room. A held batch never cancels an earlier completed batch. '
      + 'Batches / step limits completed conversions, not output units. Leave it blank for no limit. '
      + 'Clicks and triggers share the same allowance until the step advances. A blocked attempt '
      + 'uses no slot. Limit reached means another input batch was ready, not that the outputs would fit.',
  },
  {
    id: 'node-register', category: 'Nodes', title: 'Register',
    keywords: 'value formula compute derived variable score price calculation',
    body: 'A register holds a value calculated live from a formula rather than a '
      + 'stock of resources. Feed it the values it needs through state '
      + 'connections, give each one a variable name, then write a formula such as '
      + 'gold * 2 that the register recomputes every step. Registers are useful '
      + 'for derived numbers (a score, a price, a difficulty level) that depend '
      + 'on the rest of the model. Chained registers resolve in the same step, so '
      + 'a register can build on another register’s result without a lag.',
  },
  {
    id: 'node-delay', category: 'Nodes', title: 'Delay',
    keywords: 'wait hold time shift cooldown shipping latency buffer',
    body: 'A delay holds resources for a fixed number of steps and then releases '
      + 'them, preserving the amount but shifting it later in time. Set Delay steps '
      + 'to control the wait: a delay of three releases each batch three '
      + 'steps after it arrives. Use a delay to model shipping time, cooldowns, '
      + 'construction or any process that takes a while to pay off. Resources in '
      + 'transit are kept separately for each batch, so amounts that arrive on '
      + 'different steps come out on schedule. '
      + 'With several outputs, the rate on each one sets its share of a batch '
      + 'when it comes due.',
  },
  {
    id: 'node-queue', category: 'Nodes', title: 'Queue',
    keywords: 'fifo line server servers parallel process time bottleneck wait waiting throughput metrics contention lane balk renege patience lost demand abandon matchmaking login avgWait random service',
    body: 'A queue is a single waiting line that feeds one or more servers, first '
      + 'in, first out. Its process time sets how long each server takes per item '
      + 'and the server count sets how many it works at once, so throughput is '
      + 'servers divided by process time. One server with a process time of three '
      + 'releases about one item every three steps, while three servers triple '
      + 'that. To feed it with random arrivals, give the incoming connection a '
      + 'distribution rate such as Poisson, or a fixed rate with a chance '
      + 'percentage. Items that arrive faster than the servers can clear them back up in '
      + 'the line, so a queue is the tool for modeling bottlenecks, checkout lanes '
      + 'and contention for a scarce resource; one server is the classic '
      + 'single-lane bottleneck. Two optional limits model lost demand: a max line '
      + 'turns away arrivals that find the line full (balking), and a patience '
      + 'makes a unit that waits too long without a server give up (reneging). '
      + 'Both drop the units, unlike a capacity, which makes the source hold them '
      + 'and try again. As the run unfolds the properties panel reports live '
      + 'metrics: how many items are in service, how many wait in line, total '
      + 'throughput, the average and longest wait before service, the peak line '
      + 'length, and how many units were turned away or gave up. Formulas and checks read them '
      + 'too, as the label followed by _waiting, _served, _avgWait, _maxWait, '
      + '_peak, _balked or _reneged (Desk_avgWait). A process time formula such '
      + 'as randomInt(1, 6) draws each unit its own service time. It is the '
      + 'difference between a crowd and an orderly line.',
  },
  {
    id: 'node-trader', category: 'Nodes', title: 'Trader',
    keywords: 'trade exchange swap barter atomic partners deal market',
    body: 'A trader performs an atomic exchange between two partners, swapping '
      + 'resources only when both sides can pay in full. It pairs its incoming '
      + 'connections with its outgoing ones in order (the first in with the first '
      + 'out), and each pair trades only if both partners can afford their rate '
      + 'and have room to receive what they get. If either side falls short, '
      + 'nothing moves; there are no partial trades. The trader holds no resources '
      + 'of its own and simply counts the deals it closes. '
      + 'The rate on each connection is what the partner at its other end '
      + 'pays per deal.',
  },

  // ── Connections ──────────────────────────────────────────────────────────
  {
    id: 'conn-resource', category: 'Connections', title: 'Resource connection',
    keywords: 'flow pipe arrow rate move transfer solid',
    body: 'A resource connection moves actual resources from one node to another, '
      + 'drawn as a solid arrow. Its rate sets how much flows each time it fires, '
      + 'whether a fixed number, a dice roll, a formula or a random draw from a '
      + 'distribution. Resource connections are the pipes of the model: they carry '
      + 'the stuff that pools store, drains consume and converters transform. A '
      + 'connection from one pool to another is also how you transfer holdings '
      + 'between them, so you can add a condition or an interval to move funds only when a '
      + 'balance is high enough or only every few steps. Most connections you draw '
      + 'will be resource connections.',
  },
  {
    id: 'conn-state', category: 'Connections', title: 'State connection',
    keywords: 'dashed signal information role trigger modifier activator condition label received receipt color stock',
    body: 'A state connection carries information rather than resources, drawn as '
      + 'a dashed arrow. Instead of moving stuff, it reports a node’s value to '
      + 'somewhere else, where it can drive a register’s formula, modify a '
      + 'quantity, trigger a node, gate a flow with a condition or enable and '
      + 'disable a node as an activator. Pick the role in the connection’s '
      + 'properties. State connections are how the parts of a model sense and '
      + 'react to one another. '
      + 'As a variable it is set every step to the source’s value: what a '
      + 'pool holds, what a source has produced, what a drain has consumed or '
      + 'what a register reads. On a pool, Variable and Activator can read Received instead of Stock. '
      + 'Net change instead subtracts the previous closing balance from the latest one, including modifiers and between-step actions. '
      + 'It starts at zero even for a stocked pool. For Received, choose All types or one color. For example, set Received → Red and an activator above zero on an automatic source. '
      + 'One or more red arrivals let the source act on the next step, even when the pool spent just as much. '
      + 'Only actual transfers count, not blocked requests, edits or modifiers. The initial reading is zero. '
      + 'Clicks between steps join the next step’s arrivals. A new completed step replaces the previous total.',
  },
  {
    id: 'conn-colors', category: 'Connections', title: 'Resource colors and filters',
    keywords: 'color colour filter type kind route gold wood multiple resources',
    body: 'Every resource carries a color, which lets a single model move several '
      + 'distinct kinds of resource through the same network. A source emits one '
      + 'color, a converter stamps its output with another and pools keep a '
      + 'separate tally for each color they hold. Put a color filter on a '
      + 'connection to pass only matching resources and block the rest, which is the way '
      + 'to route gold one direction and wood another. Without a filter, a '
      + 'connection moves resources of any color.',
  },

  // ── Logic and control ──────────────────────────────────────────────────────
  {
    id: 'activation', category: 'Logic and control', title: 'Activation modes',
    keywords: 'automatic passive interactive starting fire when act trigger click',
    body: 'A node’s activation mode decides when it acts. Automatic nodes fire '
      + 'on their own every step and drive most models. Passive nodes never fire '
      + 'by themselves and wait to be set off by a trigger from elsewhere. '
      + 'Interactive nodes fire only when you click them during a run, which is '
      + 'how you build buttons and player choices. Starting nodes fire once at the '
      + 'beginning of the run and then go quiet, handy for one-time setup.',
  },
  {
    id: 'triggers', category: 'Logic and control', title: 'Triggers',
    keywords: 'trigger fire passive cascade every nth chance propagate activate',
    body: 'A trigger is a state connection that fires its target the moment its '
      + 'source fires, letting one event set off another. It is the way to drive '
      + 'passive nodes: when the source acts, the trigger passes the activation '
      + 'along. Tune it so it does not fire every time, setting it to fire only every '
      + 'Nth activation, or give it a percentage chance so it fires at random. '
      + 'Choose one groups the forward triggers of one Source. Weights of 1 and 3 give '
      + 'one chance in four and three in four; zero disables a wire. This replaces chance '
      + 'and cadence until you switch back to Independent. Failure triggers stay separate. '
      + 'With no resource outputs the Source can choose directly on a click or scheduled fire. '
      + 'A blocked choice is not retried. Fired means activation, not guaranteed delivery. '
      + 'Triggers cascade safely, and the engine guards against loops so two nodes '
      + 'that trigger each other will not hang the simulation.',
  },
  {
    id: 'reverse-triggers', category: 'Logic and control', title: 'Reverse triggers',
    keywords: 'reverse fail failure empty shortage fallback alarm else',
    body: 'A reverse trigger is the mirror image of a trigger: it fires its target '
      + 'when the source fails to act rather than when it succeeds. A source fails '
      + 'when it cannot do its job, most often a pool that is empty or lacks the '
      + 'resources its outgoing connection needs. Use a reverse trigger to react '
      + 'to shortages, raise an alarm when a stock runs out or kick off a fallback '
      + 'when the usual path is blocked. It turns failure into a signal you can '
      + 'build on.',
  },
  {
    id: 'activators', category: 'Logic and control', title: 'Activators',
    keywords: 'activator enable disable gate threshold operator between unlock prerequisite',
    body: 'An activator is a state connection that switches its target node on or '
      + 'off based on a value. Compare the source’s value against a threshold '
      + 'with an operator such as greater than, at least or a between range, and '
      + 'the target is allowed to fire only while the test passes. Activators are '
      + 'the gatekeepers of a model: use one to keep a process idle until a '
      + 'resource builds up, to shut a feature off once a limit is reached or to '
      + 'model prerequisites and unlocks. The source can be any node, including a '
      + 'register, so you can gate on a computed value, unlocking a stage only once a '
      + 'level register reaches 5, say. When the test fails, the target simply does '
      + 'nothing that step. '
      + 'For a pool, choose Received instead of Stock to test arrivals from the last completed step, optionally by type. '
      + 'Net change tests the whole balance. Gain means above zero, Loss below zero and Changed either direction. '
      + 'A receipt and equal spending cancel for Net change, but not for Received. '
      + 'For example, Received Red > 0 lets the next scheduled action run even if spending kept the balance unchanged. '
      + 'A range written a..b includes both ends. The wire shows its own permission, not whether the target fired. '
      + 'Scheduled actions read permission at the start of a step. A change by the end is visible to the next scheduled step. '
      + 'To act once on opening rather than repeatedly while open, use a 0/1 register named Open. '
      + 'Make a second register with the formula (Open == 1 and prev(Open, 0) == 0) ? 1 : 0 and use it as the activator source with == 1. '
      + 'The default 0 counts an initially open state as an opening. Use prev(Open, 1) instead to wait for a reopening.',
  },
  {
    id: 'conditions', category: 'Logic and control', title: 'Conditions, chance and intervals',
    keywords: 'condition chance probability interval gate fire compare threshold variable formula expression',
    body: 'A connection can gate its own firing in three ways. A condition '
      + 'compares a value (the source’s amount or a named variable) against '
      + 'a threshold and fires only when the test passes; choose Formula to '
      + 'write any expression instead, such as a + b >= 1, and the connection '
      + 'fires while it is nonzero. A chance gives the '
      + 'connection a percentage probability of firing each time, for randomness. '
      + 'An interval fires the connection only every few steps rather than '
      + 'continuously. Follow a variable to set the interval before rolling chance. A register '
      + 'sets the next step’s period; a per-step variable uses its new sample. Positive values '
      + 'round to whole steps (minimum 1); missing, nonpositive or invalid values use the fallback. '
      + 'Count from step 1: changing from 4 to 3 after step 6 makes step 7 due, then 10 if unchanged. '
      + 'Due does not guarantee a transfer. Combine settings for a 50% chance to spend '
      + 'gold, but only while the player has more than 10. All three are skipped when the node '
      + 'acts on a click, yours or the artificial player\'s, or on a trigger. For luck there, roll the '
      + 'rate instead, with a formula such as 8 * randomInt(0, 2), which gives 0 or 8. A trigger wire '
      + 'also has a chance of its own.',
  },
  {
    id: 'capacity', category: 'Logic and control', title: 'Capacity',
    keywords: 'capacity limit cap ceiling full maximum storage overflow work-conserving',
    body: 'Capacity is the most a node can hold, set in the Capacity field of a pool '
      + 'or converter. Once a node reaches its capacity, '
      + 'it refuses further inflow, and the engine is work-conserving, so resources '
      + 'that cannot fit are offered to other nodes or stay with their source '
      + 'rather than vanishing. Leave capacity unlimited for an open-ended '
      + 'stockpile, or set a ceiling to model storage limits, maximum health or '
      + 'any cap that should push back on the rest of the system. Capacity shapes '
      + 'contention, since a nearly full node leaves less room for everything '
      + 'competing to fill it.',
  },
  {
    id: 'flow-mode', category: 'Logic and control', title: 'Push and pull flow',
    keywords: 'push pull demand draw policy all any atomic flow mode direction',
    body: 'Flow direction decides who initiates a transfer. By default a model '
      + 'pushes: the upstream node fires and sends resources downstream. Switch a '
      + 'pool or drain to pull and it reaches upstream instead, drawing in what it needs '
      + 'each step. Pull comes with a policy: pull-all is atomic and moves nothing '
      + 'unless every provider can supply its full share and the node has room for '
      + 'all of it, while pull-any takes '
      + 'whatever each provider has available. Pull is the right model for '
      + 'demand-driven systems, where consumers ask for resources rather than '
      + 'waiting to be fed.',
  },
  {
    id: 'end-conditions', category: 'Logic and control', title: 'End conditions',
    keywords: 'end goal win lose finish halt stop target operator victory',
    body: 'An end condition halts the whole simulation the moment a node’s '
      + 'value meets a target you set. In a node\'s Goal section, choose an operator '
      + 'and a value, and the run stops as soon as the test passes, for instance when '
      + 'a score reaches 100 or a health pool hits zero. End conditions define '
      + 'what winning, losing or finishing means for your model, and the status '
      + 'bar reports which node ended the run and on what step (or a tie, when '
      + 'several goals are met on the same step). In a Monte Carlo '
      + 'batch, the engine also tracks how often and how quickly the goal is '
      + 'reached.',
  },
  {
    id: 'milestones', category: 'Logic and control', title: 'Milestones',
    keywords: 'milestone pacing first time reached held longest streak stretch light threshold shortage duration progress',
    body: 'A milestone marks the moment a node reaches a value without ending '
      + 'the run, which is how you measure pacing: the first upgrade, the '
      + 'first empty shelf, how long a shortage lasts. In a node’s '
      + 'Milestone section, choose an operator and a value. The light on '
      + 'the node is dark until the milestone is reached, bright while the '
      + 'value holds and dim once it no longer does. The panel shows the '
      + 'step it was first reached, how many steps it held and the longest '
      + 'stretch in a row. That last one matters: a shop that is empty for '
      + '20 steps, one at a time, plays very differently from one that is '
      + 'empty for 20 in a row. Editing a milestone during a run starts its '
      + 'count over from there. A batch run adds a Milestones table: the '
      + 'share of runs that got there, the step by which half of all runs '
      + 'had, how much of a run it held on average and the longest stretch '
      + 'in the median and the 90th percentile run. A node can have a goal '
      + 'and a milestone at once. To watch a second value, read the node '
      + 'with a register and give the register its own milestone.',
  },
  {
    id: 'feedback-loops', category: 'Logic and control', title: 'Feedback loops',
    keywords: 'feedback loop self regulating logistic growth balancing reinforcing oscillate carrying capacity wire influence',
    body: 'A feedback loop is where a quantity influences its own future, the heart '
      + 'of most interesting models. To wire one, publish a value as a variable with '
      + 'a state connection, then use that variable in a formula that feeds back into '
      + 'the same value. The smallest example is logistic growth: a pool of rabbits '
      + 'that publishes its count as r, with a step-mode self-modifier of '
      + 'round(0.3 * r * (1 - r / 100)). When r is small the pool grows fast; as it '
      + 'nears 100 the bracket falls to zero and growth stops, so the population '
      + 'regulates itself. Couple two such loops (foxes that eat rabbits and starve '
      + 'without them) and the one-step lag turns the coupling into boom-and-bust '
      + 'oscillation. Reinforcing loops, where a value feeds its own growth, explode '
      + 'or collapse; balancing loops, where growth throttles itself, settle.',
  },
  {
    id: 'losses', category: 'Logic and control', title: 'Losses, debt and negative values',
    keywords: 'negative below zero debt loss overdraft deficit floor clamp downside drain spend minimum volatile arrears payment balance ledger',
    body: 'A register can show a negative balance. A pool cannot spend it. Keep cash '
      + 'in a pool and record the balance in a register: opening cash plus earnings '
      + 'minus bills. The pool can send only what it holds. '
      + 'If payments take time, separate unpaid bills from money still to send. '
      + 'With 15 billed, 11 received and 4 in transit, the creditor is waiting for 4 '
      + 'but you should send 0. Subtract both received and in-transit payments from '
      + 'the bills before requesting another payment. For a loss of stock, use a '
      + 'drain or a negative modifier rather than a negative rate.',
  },

  // ── Values and formulas ────────────────────────────────────────────────────
  {
    id: 'modifiers', category: 'Values and formulas', title: 'Modifiers',
    keywords: 'modifier rate step pulse delta self interest decay compounding factor',
    body: 'A modifier is a state connection that changes a target’s quantity '
      + 'directly, in place, instead of moving resources into it. It has four '
      + 'modes, and a new modifier starts in Step mode. Rate adds factor times the source value each step, '
      + 'where factor is a fraction (enter 0.05 for 5%) that models interest, or '
      + 'decay with a negative factor. Step adds a flat amount every step. Pulse '
      + 'adds a flat amount only on steps when the source fires. Delta adds the '
      + 'factor times the change in the source since the last step. The amount can '
      + 'be a formula instead of a number. Modifiers act only on pools and '
      + 'converters, never push a target below zero, and round their per-step '
      + 'change to a whole number, so a tiny percentage of a small pool can round '
      + 'to nothing until the pool grows. Point a modifier from a node back to '
      + 'itself for compounding interest, steady decay or a homemade clock.',
  },
  {
    id: 'rate-modes', category: 'Values and formulas', title: 'Rate modes',
    keywords: 'rate decimal fractional rounding cents available draw one sample without replacement overflow spill waste drain all stock color fixed dice formula distribution normal uniform exponential poisson random seed',
    body: 'A rate sets the request, not guaranteed delivery. A fixed request of 0.3 '
      + 'asks for one unit 30% of the time and zero otherwise. It does not save up '
      + 'tenths or retry a missed payment. For exact amounts, count cents instead of '
      + 'dollars and scale stocks, limits and prices together. Keep whole items separate. '
      + 'Available requests all matching stock held by a pool '
      + 'or limited source when asked. With two red and three blue, a red wire requests two. '
      + 'Room and other requests can reduce what moves. Pull all rejects a partial share. '
      + 'New arrivals become available next step. Draw one takes one random item without replacement '
      + 'from a pool or limited source. With two red and one blue, red has two chances in three. '
      + 'Drew shows the selected color and its share just before removal. A color filter narrows '
      + 'the draw to that type. No transfer means no draw. Overflow on a push wire to a drain collects '
      + 'what that supplier offered to pools but could not fit this step. It follows the original '
      + 'offers, not a second rate, filter or chance. Use one overflow drain per supplier. '
      + 'Without one, excess stays back. Dice rolls standard notation such as '
      + '2d6 for variable output with a predictable range. Formula computes the '
      + 'rate live from an expression, so flow can scale with the state of the '
      + 'model. Distribution draws a random amount from a normal, uniform, '
      + 'exponential or Poisson curve, for realistic noise. Every random mode uses '
      + 'the simulation’s seeded generator, so a seeded run repeats exactly. '
      + 'A normal draw is a rounded bell curve around its mean, a uniform one '
      + 'is any whole number from min to max, exponential suits the time '
      + 'between arrivals and Poisson the number of events in a step.',
  },
  {
    id: 'formulas', category: 'Values and formulas', title: 'Formulas',
    keywords: 'formula expression math function round min max variable register rate binomial hypergeometric lookup curve table interpolate card deck hand draw dice pool successes step time clock tick prev previous last lag markov chain transition matrix weights pickRandom',
    body: 'Formulas let you compute values from the rest of the model using '
      + 'ordinary math. Write expressions with the usual operators and functions '
      + '(addition, multiplication, round, min, max, sqrt, log, trig and '
      + 'random functions, among others), referring to any '
      + 'variable in scope by name. Registers use formulas to derive a value, '
      + 'connections use them to set a rate and modifiers use them to size a '
      + 'change. The editor lists the variables you can reference and flags an '
      + 'expression it cannot parse, or names a variable that does not exist, so you can fix it '
      + 'before running. Only a fixed set of numeric functions is allowed, and a '
      + 'formula that cannot be evaluated counts as 0. For dice pools, '
      + 'binomial(n, p) counts successes among n tries of chance p: binomial(5, 3/6) '
      + 'rolls five d6 and counts the faces of 3 or less. lookup(x, xs, ys) '
      + 'reads a curve given as points, straight between them and flat past the '
      + 'ends: lookup(day, [1, 7, 30], [0.4, 0.2, 0.08]) is a retention curve. '
      + 'hypergeometric(N, K, n) '
      + 'counts successes among n cards drawn without replacement from N holding K: '
      + 'hypergeometric(40, 4, 7) is the copies of a 4-of card in a 7-card hand. The name step reads the '
      + 'step being run: 0 at reset, 1 on the first step, unless the model defines '
      + 'its own step. prev(x, d) reads the value x had at the end of the last '
      + 'step, or d (default 0) before the first. pickRandom(list, weights) draws '
      + 'one element by weight, and M[i, :] takes row i of a matrix, so a Markov '
      + 'chain step is pickRandom([1, 2, 3], P[prev(s, 1), :]) with the transition '
      + 'matrix written in place of P.',
  },
  {
    id: 'params', category: 'Values and formulas', title: 'Diagram parameters',
    keywords: 'parameter constant global tune balance dial setting variable change during run this run only apply controls',
    body: 'Parameters are named constants that belong to the whole model, defined '
      + 'in the Parameters panel of the diagram settings rail. Any formula can read a parameter by '
      + 'name, which makes them ideal for the numbers you want to tune in one '
      + 'place, such as a base income, a starting price or a difficulty multiplier. Change '
      + 'a parameter and every formula that uses it updates, so you can balance a '
      + 'design without hunting through individual nodes. Parameters are the dials '
      + 'of your model. With a parameter and a measurable node, choose Try settings '
      + 'to compare seeded runs from reset. Fine moves the slider in small relative steps. '
      + 'For whole numbers, choose Whole to move one unit at a time. For 0 or 1, '
      + 'choose 0/1 to switch between them. The new scale must include both your '
      + 'starting and preview values. These choices only affect this slider, not the '
      + 'model’s rules. Mark outside conditions as Assumptions. '
      + 'Apply to model keeps only Control edits, in the model, and takes the run back to step 0. A parameter cannot be '
      + 'changed for one run only: Try a change does that for a wire. Discard or leave '
      + 'the panel to drop the preview. Roles apply to this preview only.',
  },
  {
    id: 'fieldwork', category: 'Running and analysis', title: 'Fieldwork',
    keywords: 'try a change tune listen mixer map compare flow blend trail lens patch compare diagrams compact mobile canvas evidence',
    body: 'Open Fieldwork and turn a setting. Watch a different node to see how far the change travels. The chart compares the model and your trial from step 0, not the live run. If the two end together, look for an earlier split.\n\n'
      + 'On a phone, open Menu → Fieldwork. In the compact layout, Tune shows the setting, the node you watch and how its readings change. First Δ goes to the first difference. Mixer lets you try settings together. Evidence shows the map, kept readings and trail. Choose Canvas to listen to a different node, then return to Tune. Switching views leaves the trial in place.',
    related: [
      ['try-change', 'Where did my change show up? Reading the chart and canvas'],
      ['mixer', 'Which settings matter to this node? Mixer'],
      ['setting-map', 'When does one setting change the effect of another? Map'],
      ['compare-flow', 'Did the same total arrive at different times? Compare flow'],
      ['try-trail', 'How do I get back or move between trials? Trail and Blend'],
      ['listen-queue', 'Did customers leave or never get in? Queue readings'],
      ['lens', 'Which other settings give this reading? Lens'],
      ['patch', 'What if this link went elsewhere? Patch'],
      ['compare-diagrams', 'How do two different diagrams respond? Compare diagrams'],
    ],
  },
  {
    id: 'listen-queue', category: 'Running and analysis', title: 'Listen to a queue',
    keywords: 'fieldwork queue balked reneged losses turned away gave up patience max line',
    body: 'Watch a queue in Fieldwork. In system counts everyone waiting or being served right now. Turned away counts arrivals refused by a full line since reset. Gave up counts customers who joined but ran out of patience. The last two are running totals.\n\n'
      + 'The buttons compare the two readings at the step in view. Choose one to follow it in the chart, Mixer and Map. Keep reading remembers the measure too. Two queues can hold the same number of people while losing them in different ways.\n\n'
      + 'Canvas marks and the live Timeline still show ordinary node values. Moved counts transfers along a link, not losses at the queue.',
    related: [['node-queue', 'Queue rules'], ['lens', 'Find matching settings'], ['fieldwork', 'Back to Fieldwork']],
  },
  {
    id: 'compare-diagrams', category: 'Running and analysis', title: 'Compare diagrams',
    keywords: 'nearby timings delivery output pause input refill zero line up timing interval fieldwork keep pair saved library two models first difference return split undo recall',
    body: 'Each side compares a diagram with its own trial. The gap between the lines on one side is the effect to look at. The two sides need not share units, settings or even the same step.\n\n'
      + 'Choose Compare beside Mixer, or Compare diagrams in the small panel. Pick a diagram from the Library. Both diagrams start from their saved or authored values, without live changes. Use Fieldwork trial brings over a single staged turn when its readings can be reproduced.\n\n'
      + 'On each side, turn a setting and choose what to watch. For a queue, In system counts those waiting or being served now. Turned away counts arrivals refused so far. Gave up counts those who left after waiting. Switch among them to inspect the same run. Scrub the chart or use First Δ to find where Model and Tried part. Return means they agree again at that step. Split takes you to a later difference. Ended means there is no reading, not zero.\n\nOn the step slider, use Left or Right for one step. Hold Shift to jump between splits and returns in either direction. Press Escape during a chart drag to return to the step where you started.\n\n'
      + 'Select Model or Tried to follow changes in that line. Use the arrows beside the interval to visit the previous or next change. +5 since 8 means five local steps since the previous change at step 8. Back or Escape returns to the step before your first jump. The other chart stays put.\n\n'
      + 'To try an interruption, watch a pool or the number in a queue. Choose a step before the end and select Pause input. It works with fixed-rate inputs from a source or pool. The selected wire requests nothing for the next few steps, then resumes its usual rule. Other inputs can still arrive. The preview starts from Tried, without changing your diagram. With random events the same seed can play out differently after a pause.\n\n'
      + 'Leave the reading step in place and change the pause by one step. Does the stock rise or fall? A zero is an observed empty stock during the pause. A later positive reading after the pause does not tell you which wire supplied it. Exit or Escape returns to your comparison.\n\n'
      + 'To try the same length of interruption on both sides, join the other input. Each pause starts after its own step. The shorter remaining run limits the duration. A queue can keep some stock yet miss a delivery. Inspect an output wire: the two amounts compare what actually moved in Tried and with the pause, not what was requested. The totals count from the step after the pause origin through the step you are reading. Deliveries can resume while the total is still behind.\n\n'
      + 'While joined, turn the selected setting on one side. Both Tried and the paused run start over with that setting, not just the steps after the interruption. The pause and the steps you are reading stay in place. Compare the totals again: a faster queue might deliver more overall and still miss more deliveries during the trial. Restore the original setting to try the other side. Leaving the joined preview discards the temporary turn.\n\n'
      + 'To change when the pause happens, drag the timing control on one side or use its arrow keys. After 40 means the first interrupted step is 41. The reading cursor stays put. Marks along the plot show steps when the selected output delivered different amounts, even if the totals eventually match. Missing transfers are unknown, not a match. Moving the pause also moves the start of the totals. Restore the timing separately from the setting.\n\n'
      + 'With a pause of at least one step, choose Nearby to compare up to four earlier and four later starts. Each row follows the same output for eight steps after its own start. For example, +4 after 39 is step 43. A pause longer than eight steps is still in progress at the right edge. A missing observation is not a match, and the end of a run is not zero. Select a cell to see the amounts, then try that start on the full chart. Go back to the grid to restore the earlier timing and both reading steps.\n\n'
      + 'Place each cursor where you want to start, then choose Line up. First compares the first change in Model with the first change in Tried, not where the two lines split. Next visits the next change in each Tried line. Elapsed counts steps from your starting point. Gap counts steps from the previous mark. A shipment and a service desk might both start three steps later, yet deliver at different intervals. Steps belong to each diagram, not a shared clock. Exit or Escape returns to your starting points.\n\n'
      + 'Turn one setting on each side, then choose Link values. Hold models to see both at reset. Turn either setting independently and hold the linked values to try them together again. Hold with a pointer, Space or Enter. Release or press Escape to return. Each side keeps its own step. Keep pair remembers the link; Unlink leaves both settings alone. Changing a setting type, listener or diagram releases the link.\n\n'
      + 'Change replaces only the Library diagram. The Canvas setting, reading and step stay where you left them. Keep pair remembers both diagrams, settings, readings and steps. Select the pair to recall it, or Undo recall to go back. Closing Compare keeps the pairs. Closing Fieldwork or reloading the page forgets them. Neither diagram is edited.',
    related: [['fieldwork', 'Back to Fieldwork']],
  },
  {
    id: 'lens', category: 'Running and analysis', title: 'Lens: match a reading',
    keywords: 'fieldwork keep reading match map try pair nudge matches',
    body: 'Keep reading takes the tried values of the node you are watching as a target. Lens looks for pairs of settings on the Map that reproduce those values. It checks the sampled pairs, not every possible combination.\n\n'
      + 'At step asks which pairs reach the same value at one moment. Two steps holds the kept moment A while you slide B along the same trial. Each mark shows the step, value and number of matches. A+B cells match both observations on one run. A or B matches just that mark, a dash matches neither, and n/a means a step was not reached. Escape cancels a drag. Choose the original step to remove B. Whole run asks which follow the same path. If a pair disappears when you switch, inspect the traces to see where they disagree.\n\n'
      + 'Nudge matches moves each starting pair by one step on the Map. Further checks the next distance from each original pair. Select a cell to see the readings in order. In At step, What if checks a hypothetical reading after the nudge. Right corners mark the starting pairs that fit. Pin a reading with complete coverage, then change the nudge or distance. Before your first nudge, the arrows preview all matches. Follow or Pin narrows the preview. Hover or focus an arrow to highlight starting pairs whose reading would change. Hatching marks unavailable responses. Agree means one reading, Split means different readings, and a fraction shows coverage when some readings are unavailable. Hover or focus to see the values. All returns to the full group and clears the pin. Left corners keep the pinned matches. Two corners mean the same starting pair fits both checks. The numbers under the pin show the measured readings those pairs predict after your new nudge. The count beside each value is how many pinned pairs fit it. Select a value to try it. Restore or Escape returns to your original check. Changing the starting group clears the pin. Unknown means the full response was not measured. None fit rules out only these settings for that reading, not the model itself. Checking does not change the trial or filter the group. Underlines mark the cells that Follow will keep. Follow keeps the group that responded the same way at every distance, even if other groups now agree. Back reverses one move or selection. Outside the Map is unknown. Measure runs the indicated number of additional pairs just beyond the edge without moving the starting cells. Back removes that measurement. Add row or Add column makes the measured settings starting points too. It runs any remaining cells in that strip and shows all matches again. Undo returns to the smaller Map. Each axis can grow to six settings. A control limit cannot be extended. Hold compares single nudges instead.\n\nUse the arrows to inspect matches. Try pair turns both settings in your trial. To revisit a kept reading, watch the same node in the same version of the model and choose Lens.',
    related: [['fieldwork', 'Back to Fieldwork'], ['setting-map', 'Read the Map'], ['try-trail', 'Keep a whole trial instead: Trail']],
  },
  {
    id: 'patch', category: 'Running and analysis', title: 'Patch: try a different route',
    keywords: 'fieldwork redirect cut original pick target resource link transfer',
    body: 'In the wide Fieldwork workspace, choose Patch and pick a resource link on the canvas. Use Pick target to try another destination. Switch between Original, Redirect and Cut to see what depends on that route.\n\n'
      + 'Moved describes the link. End describes the node you are watching. A link can carry a different amount and still leave the node at the same final value. If First appears, jump there to see when the readings first differed.\n\n'
      + 'The routes are previews. Clear removes the routing changes without redrawing your model.',
    related: [['fieldwork', 'Back to Fieldwork'], ['compare-flow', 'Inspect one wire with Compare flow']],
  },
  {
    related: [['fieldwork', 'Back to Fieldwork']],
    id: 'try-change', category: 'Running and analysis', title: 'Try a change',
    keywords: 'try a change click knob turn servers max line patience range lines point target reach nearest slider rate chance start starting amount weight watch what if compare before after preview split dice differ apply run live now while running change during run this run only rerun replay again intervene capacity consumes process time mark marks arrow hollow bars canvas which nodes differ affected listen corners',
    body: 'Turn one setting and see what it does before you keep it. Select a wire or a node and '
      + 'choose Try a change, in its settings or with a right click. A wire turns its rate, interval or '
      + 'chance, a wire out of a gate its weight, and a node its starting amount. A pool or converter with a limit also turns its capacity, '
      + 'a converter what it consumes and its batch limit when set, a delay how long it holds arrivals, and a queue its process time and number of servers. A formula can set process time while you still change how many units the queue serves at once. Max line limits waiting units; Patience limits waiting steps. For either, 0 (∞) means no limit. '
      + 'Watch picks the node you care about. It stays while you '
      + 'select other wires and nodes to turn those too. '
      + 'What you turned stays turned when you go on to another setting, and is listed in the mixer: Circuit Lab, Consumes 3 → 10. '
      + 'The lime line, the faint lines, the map and Compare flow all have those changes, the gray line has none. Click a name in the list to turn that one again, or its cross to put it back. '
      + 'All back returns every setting to the model and keeps the node, the map and the steps you were looking at. Bring back turns to what you tried before that, and leaves what you turned since. '
      + 'Closing the panel ends the try. If anything else was turned, Bring back is offered when you open it again, until the page is closed. '
      + '\n\nThe gray line is the model as it is, the lime line is with the change. Both start from a '
      + 'reset and from the same seed. (A model without a seed borrows one here, and rolls its own '
      + 'when you run it.) Splits at step 3 is where they first differ. Same from '
      + 'step 12 means they agree again from there to the end, for a tenth of the run or more. The same value does not mean the '
      + 'same story: look at another node too. '
      + 'Dice differ from step 4 means the change made the model roll more or fewer dice, so from '
      + 'there on some of the gap can be luck. This is one run. To know if a change really '
      + 'helps, apply it and run a batch. '
      + '\n\nThe faint lines are the same run at other values across the range. Point at a spot '
      + 'on the chart to see which value leads there: Rate 6, Shop 35 at step 49. Also 7, 8 lists '
      + 'values that read the same at that step, and their lines show how they got there. No line at 15 means no '
      + 'value played comes close, and Nearest is the closest one. A value between two lines was not '
      + 'played. Click to turn the knob to the value, or move away to leave it. On the '
      + 'keyboard, the arrow keys move along a line and between lines, and Enter picks. '
      + 'Range turns the faint lines off, so the chart fits the two main ones, and the map if it is open. '
      + '\n\nThe canvas marks every node whose value is not the same with the change, at the step you look at. That is the last step, or the one you point at '
      + 'or stay on in a chart. An arrow up means more and an arrow down means less. A hollow mark with = means it was different before that step and is the same now. '
      + 'A node without a mark has been the same so far. The bars run from the first step to the last and are high where most steps differ. A node that goes up and down can be hollow at one step and full at the next. '
      + 'The line in the corner of the canvas names the step and counts the marks: Lime line at step 80, 6 more, 9 less, 9 differed earlier. Point at a mark to read both values, or click it to see its two lines in the chart. A diamond stands for a value that is neither more nor less, such as one that is no number. '
      + 'Move along the chart to see the marks spread. The step stays while you go from the upper chart to a mark. In the lower one, click a step to stay on it: the marks then go back to that one. They always compare the lime line with the gray one, also while you point at a faint line or a cell of the map. '
      + 'The arrow in the corner of the panel leaves only the slider, so more of the canvas is in sight. '
      + 'Click a mark to watch its node: the setting, the step and everything you turned stay. Click the node itself to turn that one. To watch any other node, right-click it and choose Watch, or use the Watch menu, which '
      + 'lists the nodes in the same three groups. The white corners are around the node you watch. A folded group has one mark with the number of nodes in it that differ, and each click watches the next of them. '
      + 'The marks are put away while a run plays or is replayed. After a pause the numbers in the nodes are from the run on screen, and the marks are still about the two lines in the chart. The button with two arrows hides them. '
      + '\n\nA mark says that a value differs, not why. With dice, some of it can be luck. How things are connected is shown apart from that: '
      + 'point at a setting in the mixer, or at the name of the one you turn, and its item and the resource wires in and out of it light up in pale gray. A lit wire is no sign that the change went that way. '
      + '\n\nThe trail under the chart keeps what you tried, and Undo turn takes one turn back. See Trail and undo in Try a change. '
      + 'In a wide window all of this opens as a workspace: the canvas in the middle, the slider and the chart beside it, and the mixer below. There a click on a node watches it and your setting stays on the slider. The button that says Turn and the name puts the watched node on the slider instead. '
      + 'Drag the top edge of the mixer to resize it, or use the arrow keys on it. Escape goes to the small panel on the canvas, and the button beside its question mark goes there and back, with everything you tried. '
      + '\n\nYour model does not change while you turn. Apply to model keeps everything you turned as one undo step and '
      + 'takes the run back to step 0. Click the old value, or double-click the slider, to go back. '
      + '\n\nApply to run uses the value in the run on screen instead, from the next step on. It works for a '
      + 'wire: its fixed rate, interval, chance, or weight out of a gate. An interval of 3 is due on steps 1, 4, 7 and so on, even when changed mid-run. It takes one setting, so it is off while another one is turned too. The chart still shows the model '
      + 'from step 0, not this run, as the line above it says. The wire reads 3→6: 3 in the model, 6 in this run. Each change is listed '
      + 'with its step, and so are your clicks on nodes that wait for one, and amounts changed by hand while it runs: Step 5 Box Clicked 3×, '
      + 'Step 6 Shop Amount 12 → 50. An amount you type is set to that number again, and the plus and minus buttons add or take that many. The newest 100 are shown. Undo takes the changes to wires back and returns the run to step 0, and Redo brings that run back until you play another. Reset drops them. They are not saved, and a batch leaves them out. '
      + '\n\nRerun plays the run again with the same seed and the same changes, and compares. Differs from step 12 '
      + 'means something that is not in the list changed the run by then. '
      + 'An edit to the model counts from step 0 in the rerun, so it can show much earlier than you made it. The cross plays the run again without that line and keeps the other run as a branch. If the rerun differs, nothing is removed. '
      + 'While a change is on, editing the same setting changes the model and not this run. '
      + 'Later changes stay, and the dice can fall differently, so the gap between two single runs is not all due to the change.',
  },
  {
    id: 'mixer', category: 'Running and analysis', title: 'Mixer: compare settings',
    keywords: 'fieldwork meter lights observe',
    related: [['fieldwork', 'Back to Fieldwork']],
    body: 'Each setting in the mixer has a meter, and you can put in ones you have not turned: with the button next to the setting, or with Add a setting under the list. '
      + 'The meter plays up to ten values across the range of its setting while all the others stay as you have them, and counts the runs that are not the same for the watched node at some step. '
      + 'All 9 the same, was 9 means that none of the 9 values played makes a difference to that node now, and that each did in your model. The setting can still matter: at another value, for another node, over more steps or with another seed. The lights show the count: lime is now, gray is what your model has on top of that. '
      + '\n\nPoint at a setting to see its runs in the chart, the values they cover and where they end. More different runs is not a bigger effect. In a model with dice some of them can be luck, as with the lines. The map plays values close by and the meter the whole range, so one can find a difference the other does not. '
      + 'The cross of a setting that is not turned takes it out of the mixer.',
  },
  {
    id: 'compare-flow', category: 'Running and analysis', title: 'Compare flow: follow a wire',
    keywords: 'fieldwork wire moved amount total first difference step',
    related: [['fieldwork', 'Back to Fieldwork']],
    body: 'Compare flow shows what one wire moved in each step, before and after, on the same steps as the chart above. '
      + 'It starts with the wire you turn, and the Flow menu picks another without changing the knob or the node you watch. '
      + 'Into and From follow adjacent wires in the preview. Back retraces your choices. A connection alone does not tell you what caused a change. '
      + '\n\nMoved 69 → 69 is the total of each run, and Step 7: 6 → 4 is one step of them. The totals can match while the steps do not, and '
      + 'a node can hold the same amount while more passes through it. Point at the lower chart to read a step. A click or the arrow keys '
      + 'stay on it. First difference goes to the first step where the wire moved another amount. Match and Split jump to where the amounts moved per step agree again or differ again. Back returns to the step and the '
      + 'node you had before. 0 means nothing moved in that step. At reset is before the first step, ended means that run had stopped, and '
      + 'no wire means there is no such wire. These are amounts, not reasons. To see why a wire moved nothing, open one run of a batch.',
  },
  {
    id: 'setting-map', category: 'Running and analysis', title: 'Map: turn two settings',
    keywords: 'fieldwork grid two settings second both stops mattering no effect influence',
    related: [['fieldwork', 'Back to Fieldwork']],
    body: 'Map turns a second setting too. It starts with the one you turned before this one, and the menu has the others. Each cell is one run '
      + 'with both values, and shows what the watched node ends at. The first setting goes across, the second down. A line between two '
      + 'cells means their runs differ at some step, even if they end the same. No line means the watched node did the same at every '
      + 'step, so a plain patch is where a setting stops mattering to it. Move through the second setting to see what brings its effect back. '
      + 'That goes for these values and this seed, not for every value in between. Point at a cell, or use the arrow keys, to see its line in the chart above. '
      + '\n\nClick it or press Enter to turn both settings to it. The underlined cell is your model as it is. With other settings held there is none, because every cell has those too. Pick another second setting and the one before it is held. Type a value further away and the map moves there. For many '
      + 'runs per cell, use a sweep with two parameters.'
      + '\n\nWhen you open a changed Mixer strip, a boundary marks two neighboring columns where a row switches between matching and differing from the reference row in that column. '
      + 'Capture keeps the selected boundary and completed measurements for this visit. Recall it and use Wider to step back through the intervals. For a later visit, use File → Save Fieldwork finding to keep one boundary and up to 16 measurements within the 64 KiB file limit. '
      + 'The file keeps four watched paths: the reference row and the selected row at each column. The arrows run from the reference to the selected row, not from left to right across the grid.',
  },
  {
    related: [['fieldwork', 'Back to Fieldwork']],
    id: 'try-trail', category: 'Running and analysis', title: 'Trail and undo in Try a change',
    keywords: 'blend A/B morph interpolate trail stop number capture captured recall history undo turn go back return experiment snapshot compare earlier crossed out lime underline step cross',
    body: 'When you pause after a turn in Try a change, the trail at the bottom of the panel gets a numbered stop. Point at a number to read what the watched node did and what was turned. Click it to go back there. '
      + 'That brings back the whole experiment: every setting you turned, the mixer, the node you watched, the number of steps, the step you stayed on, the map and Compare flow. '
      + 'The number filled with lime is where you are now. A number with a lime line under it has the same changes, with something else in view. '
      + 'Of the stops it makes by itself, the trail keeps the last 20. Captured stops have an outline and all stay. '
      + 'Capture keeps the experiment as it is on screen. That includes the step you stay on or, if there is none, the one you just pointed at with the mouse or the arrow keys. On a touch screen, open Compare flow and tap a step first. '
      + '\n\nCapture two stops with different settings, then choose Blend. Pick A and B by their stop numbers. Moving the slider turns only settings changed in either capture. Other settings stay where you put them. A setting turned at just one end starts from its model value at the other. '
      + 'The slider moves the inputs, not the results. Whole units round, so a small move can do nothing, then change several readings at once. Watch, the step and the comparison stay yours. Custom means your current settings do not match the slider. Choose Trail to see the stops again. '
      + 'Step 18 with a cross, next to the numbers, is the step you stay on. The cross goes back to the last step. '
      + '\n\nUndo turn takes back the last thing you turned, and leaves the node you watch and everything else in view. A drag of the slider is one turn, from press to release. Escape while you drag takes it back. '
      + 'After you went to a stop, the same button says Undo recall and brings back everything as it was before that. '
      + 'None of this is the undo of your model. That one is in the toolbar and on Ctrl+Z, also while the panel is open. '
      + 'A crossed out number belongs to another version of the model, from before or after an edit. It works again when the model is the same again, for example when you undo Apply to model. '
      + 'The trail belongs to the open diagram and is gone when you close the page.'
      + '\n\nTo take one finding with you, recall the stop or stage a setting, choose a step, then use File → Save Fieldwork finding. '
      + 'The file includes the setting names and values, seed and both measured paths for the watched node, not the model. Keep your diagram separately. '
      + 'File → Open file shows the recorded readings. With the same diagram and seed in the desktop workspace, Resume recalculates both paths and captures the match. Undo recall takes you back. '
      + 'Use a plain node reading or one Mixer boundary within slider ranges. Resume checks each measurement before restoring Wider. Other maps, Lens, Blend, Patch, Flow, Back paths and queue counters are not saved.',
  },
  {
    id: 'custom-vars', category: 'Values and formulas', title: 'Custom variables',
    keywords: 'custom variable list array interval dice math random gaussian uniform values table row record column weight series missing observation exact step known import csv json local',
    body: 'Custom variables are named values that any formula can read, defined in '
      + 'the Custom variables panel of the diagram settings rail. Each one is one of '
      + 'six kinds. Step series reads the exact simulation step, without rolling or filling gaps. '
      + 'For Visits, enter “step count” on the first line, then “1 0” and “3 ?” on separate lines. '
      + 'Visits is 1 for a recorded row, 0 otherwise. Visits_count_known is 1 for a number, even zero. '
      + 'Use Visits_count only when known: missing values have a numeric fallback of 0. '
      + 'Track the known flag alongside a reading when comparing runs. '
      + 'Import observations reads a local CSV or JSON array. Choose the step key and check the '
      + 'columns to keep. Units are name suffixes, not conversions. Apply & reset stores the selected '
      + 'readings in the model and blocks links and embeds. Saved files still include the data. '
      + 'Interval picks a random number between a min and a max. Array '
      + 'picks one entry at random from a list of numbers you supply, such as a '
      + 'set of loot values. Dice rolls notation such as 2d6. Table draws one row '
      + 'of a table you write as text, such as attr d; 6 2 x3; 4 1 (column names, '
      + 'then rows, each with an optional weight xN), and publishes every column '
      + 'of that row as name_column, so test_attr and test_d always come from the '
      + 'same row. Math computes its value '
      + 'from a formula over the other variables. The random kinds can draw '
      + 'uniformly or cluster around the middle (gaussian), and non-series variables '
      + 'update either every step or once each time you press Run. Reference a '
      + 'variable by name in any formula, the same way as a parameter.',
  },
  {
    id: 'time-clocks', category: 'Values and formulas', title: 'Time, clocks and seasons',
    keywords: 'time step tick clock counter age countdown season seasonal cycle periodic sine wave when current',
    body: 'Every formula can read step, the current step number: 0 at reset and 1 '
      + 'on the first step. Use it to drive an age, a countdown or a schedule, for '
      + 'example step >= 10 to switch something on after ten steps. For a repeating '
      + 'seasonal signal, use a periodic formula: 1 + 0.5 * sin(2 * pi * step / 52) '
      + 'rises and falls over a 52-step year, which you can multiply into a growth '
      + 'rate so production waxes and wanes with the seasons. A variable of your own '
      + 'named step takes its place.',
  },
  {
    id: 'compute-accumulate', category: 'Values and formulas', title: 'Computing vs. accumulating',
    keywords: 'register pool accumulate cumulative running total compound remember recompute instantaneous inflation balance',
    body: 'Registers and pools answer two different needs, and picking the wrong one '
      + 'is a common early mistake. A register is recomputed from its formula every '
      + 'step: it holds an instantaneous value and cannot see its own previous '
      + 'result, so it is ideal for a derived number like a price or a score but '
      + 'useless as a running total. To accumulate or compound a value over time '
      + '(a cumulative tally, an inflation index, a savings balance), use a pool with a '
      + 'self-modifier instead: the pool carries the value forward and the modifier '
      + 'grows or shrinks it each step. The rule of thumb: a register computes, a '
      + 'pool remembers.',
  },

  // ── Running and analysis ───────────────────────────────────────────────────
  {
    id: 'running', category: 'Running and analysis', title: 'Running and stepping',
    keywords: 'run pause step reset speed tick play debug counter',
    body: 'Run advances the simulation continuously and animates resources as they '
      + 'move, while Step takes a single tick so you can inspect the model one '
      + 'beat at a time. Reset returns everything to its starting state. The speed '
      + 'control sets how fast a run plays, and the step counter shows how far it '
      + 'has gone. Click the step counter to run a set number of steps and then '
      + 'pause. Stepping is the best way to debug a model, since you can watch '
      + 'exactly what each node does before the next tick.',
  },
  {
    id: 'interactive', category: 'Running and analysis', title: 'Interactive nodes',
    keywords: 'interactive click button player choice ability play prototype pulse',
    body: 'An interactive node fires only when you click it during a run, turning '
      + 'your model into something you can play. Set a node’s activation to '
      + 'interactive, press Run, then click the node to make it act on demand, '
      + 'the basis for buttons, abilities and player decisions. Pulse modifiers '
      + 'attached to an interactive node apply on each click, so a single press '
      + 'can add to a score or spend from a stockpile. It is how a diagram becomes '
      + 'a prototype you can actually try.',
  },
  {
    id: 'timeline', category: 'Running and analysis', title: 'Timeline chart',
    keywords: 'timeline chart graph plot history hover scrub series steps line compare brush normalize log linear legend show hide all toggle',
    body: 'The timeline chart plots node values over the course of a run so you can '
      + 'see how stocks rise, fall and settle rather than reading a single snapshot. '
      + 'Open it from the Analysis menu and it tracks the run live. Each node gets a '
      + 'legend chip above the chart: click one to hide or show its line, or use the '
      + 'Show all / Hide all chip to toggle every series at once when the chart gets '
      + 'crowded. Hover the chart to read every series at a step; drag across a range '
      + 'to compare two moments in time, where the panel shows each node\'s value at both '
      + 'ends and the delta between them. Press Clear or Esc to dismiss the '
      + 'comparison. The Y-axis scale control in the header switches between Linear '
      + '(raw values on a shared axis), Log (decade ticks, useful when series differ '
      + 'by orders of magnitude) and Normalized (each series scaled from 0 to 100%, '
      + 'for shape comparison). The scrub slider beneath the canvas replays any past step '
      + 'without rerunning.',
  },
  {
    id: 'monte-carlo', category: 'Running and analysis', title: 'Monte Carlo batch',
    keywords: 'monte carlo batch random runs mean min max histogram select range tail at least at most follow export selected seed sweep sensitivity statistics cancel spread over time fan chart bands percentile tails p1 p5 p95 p99 add more runs how many enough precision margin rare few runs exact same in all uncertainty estimate confidence time to goal median steps until win rate win loss drop pity tries pulls unlucky 99th percentile quantile interval',
    body: 'The Monte Carlo modal offers three analyses, all sharing the Runs, Steps '
      + 'and Seed settings at the top (an empty Seed uses the diagram\'s saved seed, '
      + 'if it has one, so a saved seed repeats batches as it does single runs). '
      + 'Batch run executes every trial and '
      + 'summarizes where each tracked node lands, in two halves. Spread is how much runs '
      + 'differ from each other (sd, min, max, percentiles). It belongs to the model, so more runs '
      + 'draw it more sharply but do not shrink it. Estimate is the mean and how sure this batch is of it: '
      + 'the 95% interval, which more runs do narrow. Under it, a count such as 6/1000 not 0 means '
      + 'almost every run landed on 0 and six did not. Those six decide the mean, so treat the '
      + 'interval as rough. "Same in 60/60" means no run differed, which is not a promise that none '
      + 'will. "Exact" is that promise: nothing random was drawn, so every run is the same. '
      + 'Tails adds p1, p5, p95 and p99, the unlucky and lucky ends. A count under a percentile, such as 100/368, '
      + 'is the runs you have over the fewest it takes to be sure of it. '
      + 'More runs, under the table, keeps the runs you have and plays new ones on the same frozen setup, even if you '
      + 'have changed the model since. 100 runs and then 100 more give exactly what 200 would. '
      + 'Say what you want to know and how closely, and it says about how many more that takes. '
      + 'It is an estimate from the spread so far, and a rough one when only a few runs differ. Pick the distance before you '
      + 'look, and add that many. Adding runs until the result looks good favors a lucky one. Select a bar to follow '
      + 'the same runs across nodes and steps. The lime part of every bar is those runs, '
      + 'the gray part is the rest. Hold Shift and select another bar for a range, or '
      + 'type From and To. Both ends count, and an empty one means no limit, so an empty To '
      + 'reads as that value or more. A bar on another node, or at another step, keeps only '
      + 'the runs that match both. Remove either one and the other stays as it was. The table starts at the end of each run, '
      + 'whenever that came. Change At to look back at a step instead. When a '
      + 'goal ends runs early, a step also says how many runs got that far '
      + 'and how many ended there. The rest had already ended. They count '
      + 'with their last value, or you can count only the runs that got '
      + 'there. The two answer different questions: the first keeps the quick '
      + 'finishers, the second is about the runs that took that long. When no '
      + 'run got there, you see no runs, not a zero. The statistics and '
      + 'spread chart follow the selection. '
      + 'Goal counts, milestones, net flows and Export all runs still cover every run. '
      + 'Export selected writes one row per run and recorded step: when the run stopped, what '
      + 'ended it, and whether each value was observed then or is a finished run holding its '
      + 'last one. Open a run plays one of them step by step on a canvas of its own. Choose Show all runs to clear the selection. Below the table, '
      + 'Spread over time charts one node across the run: the wide band holds the middle '
      + '80% of runs (p10 to p90) at each step and the bright one inside it the middle 50%, with the median and '
      + 'the mean drawn through them. The gray strip along the mean is its 95% interval. Run more and '
      + 'the strip gets thinner while the bands stay. The chart shows when outcomes split apart, not only where they end. '
      + 'When a node has an end condition, Time to goal reports the step by which half '
      + 'and 90% of all runs reached it (runs that never did count against it), and from '
      + '100 runs the 99% step, the unlucky one player in a hundred. Each step comes with '
      + 'a 95% interval read from the runs themselves, so "90% by pull 114" from 200 runs '
      + 'shows how far that could really be from 114; an interval that ends "over" the '
      + 'step count means the batch is too short or too small to pin it down. It also draws '
      + 'the share of runs that had reached it by each step. '
      + 'With several goals (a win and a loss, say) it also splits the runs by the '
      + 'goal that ended them. Goals met on the same step count as a tie, reported '
      + 'separately, and a goal that already holds at the start ends the run at step 0. '
      + 'Parameter sweep varies one diagram parameter across a range and runs a '
      + 'batch for each value, showing the results side by side so you can find '
      + 'the inflection point where the model tips. Sensitivity analysis nudges '
      + 'every parameter up and down by a set percentage (10% by default), one at a time, and '
      + 'produces a heatmap of elasticities, showing which knobs move which outputs and '
      + 'by how much. Any analysis can be cancelled mid-run. The last '
      + 'result stays when you close the window, with the runs you had selected, until you run '
      + 'something else or reload the page. If the model\'s rules have changed since, it says so. '
      + 'Moving things around does not count, and undoing the change clears it. A batch run '
      + 'without a seed picks one and shows it, so typing it in Seed gives the same runs again. None touch the live '
      + 'diagram; all work on copies.',
  },
  {
    id: 'run-replay', category: 'Running and analysis', title: 'Run replay',
    keywords: 'why nothing moved wire blocked not due chance missed condition off stock room shared converter gate input short ingredient recipe weight drawn share tickets others first delay queue next turn trader deal player open a run replay one trial watch step by step surprising outlier batch selected check matches differs',
    body: 'A batch says how often something happens. Run replay shows it happening. '
      + 'In a batch result, select the runs you wonder about and choose Open a run. The '
      + 'arrows go through the selected runs, and you can type any run number of the batch. '
      + 'Play it, step through it or type a step. '
      + 'For a wire driven by a player condition or goal, compare what the rule read before transfers '
      + 'with the canvas afterward. An attempt does not tell you how much moved or which rule caused a transfer. '
      + 'The run is played again from the start with the same model and the same luck, so '
      + 'every step is the real one, even a step that a long run leaves out of its '
      + 'timeline. It is then checked against the values the batch kept. Matches the batch '
      + 'means they are all the same. Differs from the batch means this is not the run the batch '
      + 'counted, which can happen when a plugin or a formula uses something other than '
      + 'the seed. '
      + 'On a matching run with parameters, stop between the first and last steps and choose Try a change. '
      + 'The canvas stays at that step. Edit a number below it to compare two continuations, starting '
      + 'with the same random state. Rate formulas read the previous step, so a change can take time. '
      + 'Pick a wire for amounts moved. Split and Return are the first difference and first match after it '
      + 'for that reading alone. Comparison stops at the original horizon or an earlier trial ending. '
      + 'Compare profile runs another saved Player profile from reset, using the same batch seed and run number. Compare all runs pairs each original run in the entire batch with the trial profile at the same seed and run number. '
      + 'Each count is the number of pairs that differed at least once, over the pairs checked for that reading. Counts can overlap. '
      + 'When one reading changes but the other matches at every shared step, you can open that group directly. '
      + 'Attempts compare whether any rule tried, not how many. Amount is the transfer on this wire each step, not the final total. '
      + 'Open a count to inspect its first example. The canvas stays on the original run. Back to comparison restores your previous wire and step. '
      + 'First difference compares shared steps only: did any Player rule attempt the action, did the mover fire, and how much crossed this wire? '
      + 'An attempt can be blocked. “Same” applies only to that reading. No attempt comparison appears without decisions on both sides. '
      + 'Earlier amount differences lists wires feeding the selected wire’s source whose amounts first differed before this wire’s first amount difference. '
      + 'Follow one to that step, then go back to your previous wire and step. Earlier does not mean responsible. '
      + 'The same seed starts the same random sequence. A rule can use a different position in it even if both runs finish the step in sync. '
      + 'Jump to the first different draw position for a matching goal rule on the selected mover, or the first shared step that ends out of sync. '
      + 'Only a single goal rule on each side with the same goal, target and chance can be paired, and both must draw. Neither marker explains a result by itself. '
      + 'The canvas stays on the original step. Scrub the shared steps to compare rule decisions, node firing and the amount moved on the selected wire. '
      + 'A trigger can fire a node even when the Player waits. Back to replay leaves the batch and active profile unchanged. '
      + 'Keep experiment holds the measured readings, selected wire and comparison step. Find them beside Run batch in Monte Carlo. '
      + 'The kept results do not rerun when your diagram changes. They last until this page closes or reloads, not in Library saves. '
      + 'Compare observations attaches one CSV or JSON column to a kept reading without running the model. '
      + 'Only exact steps with a number count. First difference jumps to the first mismatch for each side. '
      + 'Previous and Next visit measured steps, including agreements and zeroes. Kept returns to your bookmark. '
      + 'Replace observations previews the changed steps, coverage and mismatches before applying. '
      + 'File read means when this copy was loaded, not when observations were collected. '
      + 'Undo attachment change returns to the previous column during this visit. '
      + 'Saved private readings include that column. Detach it before saving to leave the observations out. '
      + 'Save readings downloads the selected comparison, including its kept step, all displayed node series and the selected wire. At the kept step, the wire also shows its recorded Original and Trial details when available. '
      + 'File → Open file brings those measurements into this visit without replacing the diagram. '
      + 'The file does not contain the simulation or engine. It cannot reproduce the run or verify who made it. '
      + 'Back to replay discards the working trial without changing your batch or kept experiments. '
      + 'Click a wire, or pick it from the list, to see what it did in the step on screen. Sent 3/3 '
      + 'means all of what it asked for moved. Anything less comes with what held it back. '
      + 'Not due 2/5: it sends every 5 steps and this is the second. Chance missed 30%: the '
      + 'roll failed. Condition off: with the value it saw and the one it needs. Stock 1/3: '
      + 'the source had 1 of the 3. Room 1/3: the target could take 1 '
      + 'at that moment, before anything it sent on in the same step. Shared stock and '
      + 'Shared room: it was split with other wires that asked. Taken earlier this step: a pull, a '
      + 'trade or another wire was served first. All or nothing: a node that pulls all its '
      + 'inputs together was missing one of them, and it says which. Rejected share 1/2 means '
      + 'the split offered one unit but the pull needed two. It took nothing. When a split leaves '
      + 'extra units, requests still waiting take turns. '
      + 'A wire out of a converter can say Input 1/3: it had 1 of the 3 it needs to start. With a recipe it '
      + 'names each ingredient that is short. What arrives during a step counts from the next one. '
      + 'A gate asks for nothing, it hands out what it holds, so its wires say how much it had. Weight 0: '
      + 'this output is off. Room 0: the target could take nothing. Drawn 0/5: 5 went out by chance and none came this way. '
      + 'Share 0/1: its part of 1, less what it got ahead before, came to less than a whole one, or '
      + 'was kept for an output that is full. What it is owed counts toward the next. No tickets left: it has had its part of this round. '
      + 'Others first: outputs that come before it, by weight or by holding less, took everything. '
      + 'Full now: the target has no room left after this. '
      + 'Out of a delay or a queue, Not due says in how many steps the next units are ready. The outputs '
      + 'of a delay divide what is due by their rates, and those of a queue take turns. Not its turn: '
      + 'what was ready went to another output. '
      + 'A trader makes the whole deal or none, so both its wires say No deal and which side fell short, by '
      + 'what it had or by room. Other side: the wire it is paired with was not open. '
      + 'Player waits: the artificial player could have clicked this node, and each of its rules says why it did not. '
      + 'The reason is written '
      + 'down while the step is played, never worked out afterward. '
      + 'The replay has its own copy of the model, as it was when the batch ran. Your '
      + 'diagram stays as it is, and closing the replay takes you back to the batch.',
  },
  {
    id: 'sensitivity', category: 'Running and analysis', title: 'Sensitivity analysis',
    keywords: 'sensitivity elasticity perturb parameter heatmap influence lever which matters tornado interval noise chance goal win rate time to goal',
    body: 'A sensitivity analysis tells you which parameters matter most. It nudges '
      + 'every parameter up and down by a set percentage (10% by default, up to '
      + '50%), one at a time, then '
      + 'measures how far each node’s average outcome moves in response. The result '
      + 'is a heatmap of elasticities (the percent change in a node per 1% change '
      + 'in a parameter), so a value near 1 means the two move together in lockstep, '
      + 'a larger value marks a powerful lever, and a value near zero means the '
      + 'parameter barely matters. Green marks a node that rises with the parameter '
      + 'and red one that falls; the brighter the cell, the stronger the link. A faded '
      + 'cell could be chance: its 95% interval (hover to see it) includes 0, and it '
      + 'does not count toward the most influential parameter. When the model has a '
      + 'goal, extra rows show how the share of runs that reach it and the steps to '
      + 'reach it respond. Like '
      + 'the batch runs it works on copies, so your live diagram is never touched. '
      + 'With many cells, about 1 in 20 that did not really move looks clear '
      + 'by chance.',
  },
  {
    id: 'scenarios', category: 'Running and analysis', title: 'Scenario branching',
    keywords: 'scenario branch checkpoint fork ghost what-if capture restore compare',
    body: 'Scenario branching lets you capture the state of a run as a checkpoint '
      + 'and explore different futures from the same starting point. Save a '
      + 'checkpoint mid-run, then fork from it to try an alternative (a different '
      + 'choice, a tweaked parameter, a stroke of luck) without throwing away '
      + 'where you were. Earlier branches stay on the timeline as ghosts so you '
      + 'can compare paths side by side. With no run seed, Reset replays the '
      + 'latest branch\'s luck while branches exist, so a change is compared against '
      + 'the same rolls. Reset with new luck (Branches panel) rolls fresh once; '
      + 'delete the branches or set a run seed to stop replaying. The Branches '
      + 'panel lists each node\'s difference from the latest branch at the same '
      + 'step, one run each side. Check with a batch reruns the branch\'s model and '
      + 'the current one 200 times on shared seeds and gives each node\'s difference '
      + 'with a 95% interval, so you can tell a real effect from luck. It compares models, so it cannot test a change made in a run. Models with '
      + 'a goal also get goal reached (%) and steps to goal rows. It is '
      + 'the tool for asking what if without rebuilding the run by hand. '
      + 'Forking keeps the current run as a branch. Checkpoints and branches '
      + 'last for this visit only and are not saved with the diagram.',
  },
  {
    id: 'canvas-charts', category: 'Running and analysis', title: 'On-canvas charts',
    keywords: 'canvas chart widget live graph track node line bar area place phase portrait state space orbit',
    body: 'A canvas chart is a live graph you place directly on the diagram to '
      + 'watch a node as the model runs, keeping the data next to the system it '
      + 'describes. Drop a chart from the palette, point it at the nodes you want '
      + 'to track, then run the model to see the line, area, bars or steps fill in. '
      + 'The Phase style plots state space instead of time: the first tracked '
      + 'node is the x axis, the second the y axis, and the run traces a curve '
      + 'that fades from oldest to newest. A closed orbit means the pair cycles '
      + 'forever (predator and prey), a spiral means it settles toward an '
      + 'equilibrium, and a curve that runs off a corner means runaway growth. '
      + 'Charts are saved with your diagram, so the view you set up is there the '
      + 'next time you open it. Use them to keep an eye on the numbers that matter '
      + 'while you build. '
      + 'On a phase chart a hollow dot marks the start and a solid one the '
      + 'live end.',
  },
  {
    id: 'editing', category: 'Building diagrams', title: 'Selecting and editing',
    keywords: 'select marquee multi-select copy paste duplicate delete right-click context menu rubber band move nudge ctrl+a select all esc',
    body: 'Click a node to select it, or drag an empty patch of canvas to rubber-band '
      + 'a group; hold Shift to add to a selection. Press Ctrl+A to select every '
      + 'node at once, and Esc to clear the selection. With something selected you '
      + 'can copy and paste it with Ctrl+C and Ctrl+V, duplicate it in place with '
      + 'Ctrl+D, nudge it with the arrow keys, or remove it with Delete. '
      + 'Right-click anything to open a context menu with those same actions close '
      + 'to hand (duplicate, copy, save the selection as a reusable component, or '
      + 'delete), and right-click empty canvas to paste, select all (Ctrl+A) or fit '
      + 'the view. Every edit is undoable with Ctrl+Z.',
  },
  {
    id: 'components', category: 'Building diagrams', title: 'Reusable components',
    keywords: 'component subgraph reuse stamp paste copy building block group selection save library',
    body: 'A component is a named building block you save from any selection of '
      + 'nodes and connections, then stamp onto the canvas as many times as you '
      + 'like. Select the nodes you want to reuse, open the Components tab '
      + 'of the Library, give the component a name and click Save (or right-click '
      + 'the selection and choose Save as component). Each time you click Insert, '
      + 'the app places a fresh independent copy (new node IDs, ready to edit) '
      + 'so modifying a placed copy never touches the saved original or any other '
      + 'instance. A copy starts with the amounts its model starts with, also when you saved or copied it during a run. '
      + 'Components are a fast way to build repeated patterns such as a '
      + 'source-pool-drain trio, a feedback loop or a probability gate, without '
      + 'redrawing them every time.',
  },
  {
    id: 'connecting', category: 'Building diagrams', title: 'Connecting nodes',
    keywords: 'draw connect arrow link wire drag tool R T resource state connection endpoint',
    body: 'To draw a connection, select the resource connection tool by pressing R, '
      + 'then drag from one node to another. A dashed ring appears around a node '
      + 'when the cursor can connect to it; releasing the mouse completes the arrow. '
      + 'For a state connection (the dashed kind that carries information rather '
      + 'than resources), press T first, then drag the same way. Once a connection '
      + 'exists, click it to select it and set its rate, mode and other properties '
      + 'in the panel on the right. A state connection can loop back to its own '
      + 'node (click the same node twice with the state tool), which is how a pool '
      + 'applies interest or decay to itself with a modifier; resource connections '
      + 'cannot self-loop. Delete a connection by selecting it and pressing Delete, '
      + 'or right-click and choose Delete. '
      + 'Drag the handle on a curved line to reshape it, or any segment of a '
      + 'right-angle line, where dragging an end segment adds a bend. '
      + 'Double-click the line to undo its reshaping.',
  },
  {
    id: 'reading-canvas', category: 'Building diagrams', title: 'Reading the canvas',
    keywords: 'shape color wire thickness light dots pulse level full change glow amount flow readout animation speed',
    body: 'A node\'s shape and outline tell you its type. Color inside it, and along '
      + 'a wire, is the resource it holds or carries. A pool with a capacity fills '
      + 'to its exact level and lights its rim when there is no room for one more '
      + 'unit. The number under a pool is how much it changed in the last step. '
      + 'When a step moves resources, the wire lights up in their color and gets '
      + 'thicker with the amount. Thickness grows slowly, since amounts can range '
      + 'from one to thousands, and stops at about a thousand. The number beside '
      + 'the wire is the exact figure. A wire '
      + 'that carried nothing goes gray. Dots travel along the wire, or the '
      + 'resource\'s own icon if its type has one, up to twelve at a time. Turn '
      + 'off Flow as dots in the view menu to see one pulse per wire instead. At '
      + 'more than 2.5 steps per second lights stay on rather than blink, and '
      + 'changes per step are hidden because they pass too fast to read. While '
      + 'you replay a long run, ~ marks an average over the steps in between.',
  },
  {
    id: 'node-planes', category: 'Building diagrams', title: 'What moves inside a node',
    keywords: 'level fill sand hourglass counter served blocked split share stock ingredients progress live',
    body: 'The outline of a node says its type, and strong color inside it is the '
      + 'resource it holds. A pool fills to its level, and is split side by side '
      + 'when it holds several resources. In a delay, sand falls as the batches inside get '
      + 'closer to leaving. A queue has its line on the left and its counter on '
      + 'the right, with a row per server that fills as a unit is served. A '
      + 'converter fills from the top left as its ingredients arrive, and its '
      + 'other half lights up when it makes something. The side of a gate shows '
      + 'how it split the last few steps, one band per output. When a full '
      + 'output makes the split miss its weights, the gate shows it: Stash 20/50% '
      + 'is a 20% share where the weight asks for 50%. A trader lights '
      + 'up in the two goods of a swap. A source with limited stock runs down '
      + 'and a drain with a goal fills up. A word under the name says why a node '
      + 'stopped: blocked (ready, but every exit is full), off (a condition '
      + 'holds it shut), empty or line full. A trader shows what the deal had '
      + 'over what it needed: Grain 1/5 is 1 grain where the deal takes 5, and '
      + 'Lumberyard full or Lumberyard room 1/3 is a side short of space. '
      + 'On fast runs a word waits until it has been true for a few steps. While '
      + 'you replay a past step, delays and queues show only their numbers, '
      + 'because history does not keep what was happening inside them.',
  },
  {
    id: 'groups-notes', category: 'Building diagrams', title: 'Groups and notes',
    keywords: 'group fold open collapse close hide put away reading blocked container label boundary annotate note sticky comment region resize corner',
    body: 'A group is a labeled container you place over a region of the canvas to '
      + 'give a set of nodes a shared name and a visible border. Drag its corner '
      + 'handle to resize it; move it and the nodes inside travel with it. '
      + 'Fold puts the nodes inside out of sight and shows one value in their place. Press the minus button on '
      + 'a selected group, or Fold in its settings. The plus button or a double-click opens it. When the group is small on screen the buttons hide, and its settings still have both. Wires that go in or out stop at the edge. Select '
      + 'one, or the group, to see which node each goes to. The folded group lists incoming and outgoing resource wires. '
      + 'An arrow between amounts shows a change over consecutive recorded steps. One number means the amount held steady or only one reading is shown. '
      + 'Longer spans show a total instead. Select a row to inspect the wire without opening the group. Beside the number of nodes it says how many are blocked, empty, out of line room or unable to trade, '
      + 'even when the value looks fine. Inspect opens the group at a named node. Back restores the fold and selection. '
      + 'A warning elsewhere in the group need not explain what happened on the selected wire. '
      + 'The warnings are hidden while you replay a past step. Reading, in its settings, picks the value. Folding changes nothing in the model: '
      + 'a run goes on, and the results are the same. It is saved with the diagram, but it is not an undo step. '
      + 'A folded group keeps the nodes it had. One you place on top of it stays outside. A note '
      + 'is a free-form text comment you can place anywhere on the canvas, useful '
      + 'for explaining what a part of the model does, narrating behavior or leaving '
      + 'a reminder. Both are added from the palette, saved with the diagram and can '
      + 'be selected and deleted like any other element.',
  },
  {
    id: 'navigation', category: 'Building diagrams', title: 'Navigation and zoom',
    keywords: 'find search name node lost ctrl f pan zoom scroll wheel fit minimap overview touch pinch drag middle button alt space navigate view',
    body: 'Scroll the mouse wheel to zoom in and out, or use the plus and minus '
      + 'buttons at the bottom left of the canvas. Click the zoom level readout to reset to 100%, or '
      + 'press Ctrl+0 to fit the whole diagram in view. Pan by dragging with the '
      + 'middle mouse button, or hold Alt or Space and drag with the left button. '
      + 'The minimap button beside them toggles a scaled-down overview of the whole '
      + 'canvas; click or drag inside it to jump to any area. '
      + 'Press Ctrl+F, or use the magnifying glass, to find something by name: type part of it, and the nodes, '
      + 'groups and notes that have it stay lit while the rest dims. Enter selects the next one and Shift+Enter '
      + 'the one before. One inside a folded group lights up the group, and Enter opens it. Escape closes the '
      + 'search and leaves you there. On a phone it is in the ☰ menu. On a touchscreen, pinch '
      + 'with two fingers to zoom and drag with two fingers to pan; a single finger '
      + 'selects and moves elements.',
  },
  {
    id: 'keyboard', category: 'Building diagrams', title: 'Working by keyboard',
    keywords: 'keyboard only tab shift accessibility screen reader focus f6 enter escape arrow nudge shortcut shift f10 context menu',
    body: 'Everything on the canvas can be reached without a mouse. With the canvas '
      + 'focused, Tab steps through nodes, connections, notes, groups and charts, '
      + 'selecting each, and Shift+Tab steps back. Press Enter or F6 to edit the '
      + 'selected item\'s properties; Escape or F6 brings you back to the canvas. '
      + 'With a node tool active, Enter places the node in the middle of the view. '
      + 'To connect, pick R or T, press Enter on the source node, Tab to the target '
      + 'and press Enter again. Arrow keys nudge the selection, Delete removes it '
      + 'and Shift+F10 opens its context menu. Press ? for the full shortcut list.',
  },
  {
    id: 'undo-redo', category: 'Building diagrams', title: 'Undo and redo',
    keywords: 'undo redo history ctrl+z ctrl+y stack revert mistake recover edit',
    body: 'Every structural edit (adding or moving a node, changing a property, '
      + 'loading a template) is recorded in a history stack. Press Ctrl+Z to undo '
      + 'the last change, and Ctrl+Shift+Z or Ctrl+Y to redo it. The stack holds '
      + '100 steps, enough for a long editing session. History is session-only and '
      + 'does not survive a page reload, though autosave preserves the latest '
      + 'diagram state. Because loading from the library is also undoable, you can '
      + 'always step back to what was there before.',
  },

  // ── Logic and control (additions) ─────────────────────────────────────────
  {
    id: 'time-modes', category: 'Logic and control', title: 'Time modes',
    keywords: 'time mode sync async synchronous asynchronous fire every phase offset rhythm rate turn-based',
    body: 'In the default sync mode, every automatic node fires together on each '
      + 'step, a turn-based rhythm where the whole model advances in lockstep. '
      + 'Switch the diagram to async mode and each automatic node runs on its own '
      + 'schedule instead, set by a fire-every count and an optional phase offset '
      + 'that staggers the start. Use async when parts of the system run at '
      + 'different rates, such as a quarterly income and a daily spending loop, for '
      + 'example. Passive, interactive and starting nodes are unaffected by the '
      + 'time mode and keep their usual firing rules.',
  },

  // ── Values and formulas (additions) ────────────────────────────────────────
  {
    id: 'resource-types', category: 'Values and formulas', title: 'Named resource types',
    keywords: 'resource type named label icon color colour holdings breakdown gold wood health per-type readout',
    body: 'Named resource types give the colors in your model a label and show '
      + 'per-type holdings in the properties panel, turning an abstract color into '
      + 'a meaningful category like gold, wood or health. Define types in the '
      + 'Resource types panel of the diagram settings rail; each type maps to one '
      + 'color and appears as a row in any node’s property panel, live-updating as '
      + 'the simulation runs. Types do not change how the engine moves or routes '
      + 'resources (that still works by color), but they make the diagram easier '
      + 'to read and give you a clear breakdown of what each pool holds. Give a '
      + 'type a new color and everything of that type changes with it; a color '
      + 'another resource already uses is refused, so two resources never merge '
      + 'by accident. A type '
      + 'can also carry an icon: pick a built-in one (coin, gem, heart, bolt and '
      + 'more) or upload your own SVG file under its row. Its resources then travel '
      + 'along connections as that icon, and pools and sources holding it show it. '
      + 'Pick a type from the color fields on sources and converters, or from '
      + 'the color filter on a connection.',
  },

  // ── Running and analysis (additions) ──────────────────────────────────────
  {
    id: 'sweep', category: 'Running and analysis', title: 'Parameter sweeps',
    keywords: 'sweep keep pair save readings replay first differences parameter range vary compare column table side-by-side balance tune inflection a/b ab test design significance difference paired common random numbers noise chance grid two parameters heatmap interaction together',
    body: 'A parameter sweep varies one diagram parameter across a range of values '
      + 'and runs a Monte Carlo batch for each value, then shows the results side '
      + 'by side so you can see the effect at a glance. Pick the parameter to vary, '
      + 'set the low and high ends of the range and how many values to test across '
      + 'it (two to 11). The output table shows per-node means for every value '
      + 'in one column each, making it straightforward to find the inflection point '
      + 'where the model tips from one behavior to another. A second table shows '
      + 'each value\'s difference from the first with its 95% interval. Every value '
      + 'reuses the same seeds, so run 7 at one value is compared with run 7 at the '
      + 'first. A shared seed does not guarantee the same events: one setting may '
      + 'use more random draws. Select a node difference to see how many runs ended '
      + 'lower, the same or higher. Even identical endings can hide earlier differences. '
      + 'Pick a run and jump to a first difference or replay either setting. '
      + 'Keep pair holds the selected reading from reset at both settings, including '
      + 'your chosen step. Save readings downloads it for File → Open file without '
      + 'rerunning or replacing your model. Save the model separately to edit it. '
      + 'A star marks a difference clear at 95%; '
      + 'with many cells, about 1 in 20 unchanged ones gets a star by chance. To '
      + 'compare two designs, sweep with two values. A milestone gets three rows: how '
      + 'many runs reached it, how much of a run it held and its longest stretch, so '
      + 'you can see which setting ends a shortage. Pick a second parameter (the "and" '
      + 'row) for a grid over both: a heatmap of any node, the share of runs that reach '
      + 'the goal or the steps to get there, plus the interaction at the corners. It is '
      + 'the first parameter\'s effect when the second is high minus its effect when the '
      + 'second is low, run by run with its interval; 0 means the two simply add up, '
      + 'and anything else means one knob changes what the other does (a drop rate '
      + 'matters less under a tight pity timer, say). Like all batch tools, '
      + 'the sweep runs on copies and never touches the live diagram.',
  },
  {
    id: 'find-setting', category: 'Running and analysis', title: 'Find a setting',
    keywords: 'find setting target search solve goal seek balance tune optimize parameter value automatic',
    body: 'Find a setting turns a sweep around: say what you want, such as a '
      + 'shop that runs dry in at most 5% of runs, and it searches one '
      + 'parameter for the value that gets you there. The target can be a '
      + 'node’s average, the goal, or anything measured of a milestone. It '
      + 'tries seven values across the range and then keeps halving the gap '
      + 'where the target starts being met, closest to the current value, '
      + 'so you get the smallest change that works. Every value runs on the '
      + 'same seeds, so the luck is the same and only the parameter '
      + 'differs. Just meets it is right on the edge: a second batch could '
      + 'land on either side. Clearly meets it has its whole 95% interval '
      + 'past the target, so it is the safer pick, and more runs bring the '
      + 'two closer together. Nearest sets how fine the search goes: 1 '
      + 'tries whole numbers only. If no value gets there you see the '
      + 'closest one, and a wider range may help. The chart shows every '
      + 'value tried. If the target is met, lost and met again inside a '
      + 'narrow gap, the search can miss it, so sweep that range to be '
      + 'sure. Nothing in your diagram changes until you press Apply.',
  },
  {
    id: 'scrubbing', category: 'Running and analysis', title: 'History scrubbing',
    keywords: 'scrub slider replay history past step rewind review non-destructive live playback',
    body: 'After a run, the scrub slider beneath the canvas lets you step back '
      + 'through the recorded history without rerunning the simulation. Drag the '
      + 'slider left and the canvas, charts and property readouts all update to '
      + 'show what the model looked like at that tick. The play button beside it replays '
      + 'the run, and Back to live jumps to the end. Scrubbing is read-only and '
      + 'does not alter the simulation state, so you can review any past step and '
      + 'then press Run to continue forward from where the run finished.',
  },
  {
    id: 'artificial-player', category: 'Running and analysis', title: 'Artificial player',
    keywords: 'artificial player actor bot scripted auto-click rule interval condition stress test interactive profile goal target chance',
    body: 'The artificial player is a scripted actor that fires interactive nodes '
      + 'automatically during a run, so you can stress-test a design without '
      + 'clicking by hand. Turn on Enabled in the Artificial player panel and add rules, where each rule '
      + 'picks an interactive node and sets when to try it. Fire on a fixed interval, '
      + 'while a named variable meets a condition or at random toward a target. '
      + 'For example, to slow buying as inventory fills, watch the inventory pool, '
      + 'set a target of 10 and a base chance of 80%. At 5 items the chance is 40%, '
      + 'at 10 it is zero and below 10 it rises again. Each rule reads the value '
      + 'at the start of the step. An attempt is a click, not a guaranteed transfer. '
      + 'The Player chance decides whether to try. A click skips the resource wire’s chance, interval and condition. '
      + 'For a payout of zero or eight with equal probability, set the rate formula to 8 * randomInt(0, 2). '
      + 'Copy a profile to try different rules. Only the selected profile acts. '
      + 'Reset with the same run seed to compare profiles from the same starting point. '
      + 'A node can be played once its Activation is set to interactive. Each '
      + 'rule rolls on its own, and a target must be above zero.',
  },
  {
    id: 'live-vars', category: 'Running and analysis', title: 'Live variables',
    keywords: 'live variables watch monitor readout values store parameter register state custom inspect debug',
    body: 'The live variables panel lists every named value in the shared store '
      + '(parameters, register outputs, custom variables and the variables published '
      + 'by state connections) and updates each one as the simulation runs. Open it '
      + 'from the diagram settings rail to watch the numbers behind the model change '
      + 'in real time, the quickest way to see why a formula or a feedback loop '
      + 'behaves as it does. It is a read-only view: the panel reports values but '
      + 'does not set them. If it is empty, run the model or define a parameter or '
      + 'variable and the values appear.',
  },

  {
    id: 'cli', category: 'Running and analysis', title: 'Headless CLI',
    keywords: 'command line terminal node cli csv trace script automation batch headless server seed param steps runs sweep sensitivity elasticity grid interaction two params together',
    body: 'The model and engine are DOM-free, so any diagram saved as a JSON file can '
      + 'be simulated from the terminal without a browser. Save a diagram with '
      + 'File → Save as JSON, then run it with `node cli.js diagram.json`. A single '
      + 'run prints a CSV trace to stdout (one column for each tracked node, one row '
      + 'per step) which you can pipe to a file or directly into another tool. '
      + 'The --steps flag sets how many ticks to run (default 200). For Monte Carlo '
      + 'analysis, --runs N executes N isolated trials and prints a summary table '
      + 'with mean, its 95% interval, sd, min, max and percentiles; add --csv to get raw per-run final '
      + 'values as a CSV instead, or --bands for each node\'s mean, p10, p50 and p90 '
      + 'at every step. --sweep p=0:1:5 runs a batch at five values of param p on '
      + 'one seed and prints each mean with its interval, then each value\'s '
      + 'difference from the first, run by run. Give --sweep twice for a grid over '
      + 'two params, with the interaction at the corners: how much one param\'s '
      + 'effect changes with the other (0 means they simply add up). --sensitivity 10 nudges every '
      + 'param 10% down and up and prints each node\'s elasticity with its interval, '
      + 'plus goal rows, and names the most influential param. --seed S makes any run or batch bit-for-bit '
      + 'reproducible. --param name=value overrides a diagram parameter without '
      + 'editing the file and can be repeated for multiple parameters. Pass --help '
      + 'for a full usage summary. The CLI is useful for scripted balance tests, '
      + 'CI pipelines and feeding results into R, pandas or a spreadsheet.',
  },
  {
    id: 'seed', category: 'Running and analysis', title: 'Run seed',
    keywords: 'seed random reproducible deterministic repeat same run rng dice distribution chance lock fixed reproduce replay',
    body: 'A run seed locks the simulation\'s randomness so a run plays out the same '
      + 'way every time. Set it in the Run seed field of the Simulation panel, '
      + 'which shows when nothing is selected. With a seed in place, every stochastic '
      + 'decision (dice rates, distributions, chance percentages, random and bag '
      + 'gates and random custom variables) draws from a seeded generator, so the '
      + 'same seed reproduces the exact same run, bit for bit. Leave the field blank '
      + 'for fresh randomness on each run. The seed can be any text or number and is '
      + 'saved with the diagram, so a reloaded or shared model reproduces the same '
      + 'outcome. A change takes effect on Reset. The run seed is the live-run '
      + 'counterpart to the Seed field in the Monte Carlo modal, which seeds a whole '
      + 'batch, and to the headless CLI\'s --seed flag.',
  },

  // ── Saving and sharing ─────────────────────────────────────────────────────
  {
    id: 'library', category: 'Saving and sharing', title: 'Library and templates',
    keywords: 'library template starter example diagram load browse manage built-in demo',
    body: 'The Library holds starter templates, reusable components and your saved '
      + 'diagrams. Starter templates are complete, pre-built models you can load '
      + 'onto the canvas from the Templates tab to see a working economy in action, a good '
      + 'way to learn how a loop is wired before building your own. Your saved '
      + 'diagrams are entries you manage yourself: give the current canvas a name '
      + 'in the Your diagrams tab and click Save to keep it, then Load to restore it later. The '
      + 'Library is reachable from the Library button in the toolbar, or from '
      + 'the menu button when the screen is narrow.',
  },
  {
    id: 'saving', category: 'Saving and sharing', title: 'Saving and loading',
    keywords: 'save load autosave library file JSON export import browser recovery',
    body: 'The diagram saves to the browser automatically on every change, so '
      + 'closing the tab does not lose your work. On your next visit the app '
      + 'restores your last diagram automatically, so you pick up where you left off. To keep '
      + 'multiple named diagrams, open the Library, name the diagram and click Save, and each '
      + 'entry is stored independently in the browser and can be loaded, renamed '
      + 'or deleted at any time. Use File → Save as JSON to download the current '
      + 'diagram as a portable file, and File → Open file to bring a saved file '
      + 'back onto the canvas. In a narrow window, such as a phone held upright, there is no File menu. New diagram, Open file, '
      + 'Save as JSON and Copy share link are in the ☰ menu at the top right. The other exports and the embed code need a wider window.',
  },
  {
    id: 'sharing', category: 'Saving and sharing', title: 'Sharing and embedding',
    keywords: 'share URL link embed iframe widget autoplay export SVG PNG GIF publish present encode hash clipboard',
    body: 'Click Copy share link in the File menu (the ☰ menu in a narrow window) to encode the current diagram into '
      + 'a URL and copy it to your clipboard. The link contains the whole diagram, so anyone you send it to opens '
      + 'the same model in their browser, with no sign-in or file transfer required. '
      + 'For a step series, Vars → Block links and embeds stops the whole diagram from being copied '
      + 'as a URL or iframe. Removing a series does not remove the block: other nodes may still hold '
      + 'its results. Undo the change to return to the earlier model. Saved files, local storage and '
      + 'downloads can still contain data. This does not revoke existing links or encrypt files. '
      + 'For a clean view without the editing chrome, add ?embed to the URL or '
      + 'append #embed to the hash; all the toolbars and panels hide, leaving only '
      + 'the canvas, useful for a presentation or a published page. To put a live '
      + 'model on a web page, choose Copy embed code in the File menu and paste the '
      + 'iframe it copies into your page. It plays on load; delete play from its '
      + 'address to start paused. SVG and PNG options in the File menu export a '
      + 'snapshot of the canvas for use outside the app, and Export as GIF records '
      + 'the next 60 steps as an animation. Export data as CSV downloads the recorded '
      + 'history of the current run, one row per recorded step and one column per node.',
  },

  {
    id: 'faucets-sinks', category: 'Running and analysis', title: 'Faucets and sinks',
    keywords: 'faucet sink inflation deflation economy balance net currency gold income spend where does it come from go',
    body: 'The Flows rail panel answers the first question of any game economy: is '
      + 'a resource piling up, and where does it come from and go? For each resource '
      + 'colour it lists the faucets that create it (sources, converter outputs, '
      + 'positive modifiers) and the sinks that destroy it (drains, converter inputs, '
      + 'queue losses, negative modifiers), each as an amount per step and a share, '
      + 'over the current run. The net per step says whether the resource is '
      + 'inflating (piling up), deflating or balanced. Moving between pools is '
      + 'neither, and starting stock is not counted. It updates as the run steps. '
      + 'It reads one run. A batch run adds a Net per step table: each resource\'s '
      + 'net with a 95% interval across runs, marked inflating or deflating only '
      + 'when it is clearly above or below 0. A parameter sweep adds a Net per step '
      + 'row for each resource at every value, and its run-by-run difference from '
      + 'the first value, and the Balanced line estimates where each net crosses 0 '
      + '(a straight line between the two swept values either side; a finer sweep '
      + 'sharpens it), with a 95% range from where the interval\'s edges cross 0; '
      + 'a side the sweep cannot bound reads "past" or "before" its last or first value. '
      + 'Zoom in reruns the sweep over that range: it removes the straight-line error '
      + 'where the net curves between values; more runs per value narrow the range itself, '
      + 'and the line says about how many give a range at most half as wide (the width '
      + 'shrinks with the square root of the runs). '
      + 'cli.js --sinks prints the table after a single run, the net with intervals '
      + 'with --runs, and the same per value with --sweep.',
  },
  {
    id: 'loops', category: 'Running and analysis', title: 'Loop detection',
    keywords: 'loop cycle reinforcing balancing circulation polarity system dynamics spiral runaway stabilize why',
    body: 'The Loops rail panel finds every feedback cycle in the diagram and '
      + 'labels it R, B, F or ?. A reinforcing loop (R) has an even number of '
      + 'negative links, so change feeds on itself and the loop amplifies, '
      + 'like interest compounding. A balancing loop (B) has an odd number, so '
      + 'the loop pushes back toward an equilibrium, like a thermostat. F '
      + 'marks a pure resource circulation (stuff going around without a '
      + 'polarity) and ? means some link has no clear direction. Links come '
      + 'from more than the drawn arrows: flows and triggers count as '
      + 'positive, reverse triggers as negative, activators take the sign of '
      + 'their operator, modifiers the sign of their amount, and formulas are '
      + 'probed numerically to see which way they lean. Click a loop to '
      + 'spotlight it on the canvas; click again to release. The command line '
      + 'prints the same table with node cli.js diagram.json --loops. '
      + 'Loops appear when influence returns to where it started, such as a '
      + 'pool feeding a converter whose output flows back, or a register that '
      + 'modifies the pool it reads. In a very large diagram the search stops '
      + 'early, so split it into smaller pieces to check for longer loops.',
  },

  {
    id: 'why-changed', category: 'Running and analysis', title: 'Why did this change',
    keywords: 'attribution spike explain breakdown inflow outflow cause click timeline popover why',
    body: 'After a run, click any point on the timeline chart to ask why that '
      + 'value changed there. A small breakdown appears: how much arrived on '
      + 'each incoming flow, how much left on each outgoing one, what '
      + 'modifiers applied, and a final line for internal changes such as '
      + 'converter consumption or queue losses. The lines always add up '
      + 'exactly to the change, even on long runs where the chart samples '
      + 'every few steps (each sample accounts for its whole span). While the '
      + 'breakdown is open the contributing connections are spotlighted on '
      + 'the canvas; press Escape or click away to close. Registers show a '
      + 'note instead, since they recompute from a formula rather than '
      + 'holding flows. The command line prints the same table with node '
      + 'cli.js diagram.json --why "Gold@120".',
  },

  // ── Economy as code ─────────────────────────────────────────────────────────
  {
    id: 'econ-text', category: 'Economy as code', title: 'Text format (.econ)',
    keywords: 'dsl text code diff git version control readable import export round trip convert',
    body: 'Save as text in the File menu writes the diagram as a .econ file, a '
      + 'readable line-based format where every node, connection and setting is '
      + 'one line of text. Because it is plain text, an economy can live in '
      + 'version control next to your game code: diffs show exactly which rate '
      + 'or capacity changed, and edits work in any editor. Open file reads '
      + '.econ files back onto the canvas, and nothing is lost in the round '
      + 'trip. A quick taste: "source Mine @ 80,100" declares a node and '
      + '"Mine -> Gold : 2" connects it to a pool at rate 2. The command line '
      + 'converts both ways with node cli.js diagram.json --to-dsl and '
      + '--to-json.',
  },
  {
    id: 'econ-assert', category: 'Economy as code', title: 'Design tests (assertions)',
    keywords: 'test ci check invariant always never eventually at end step regression balance guard rail panel average mean expected value confidence interval statistics',
    body: 'Design tests are checks written as a quantifier plus a formula: '
      + '"always gold < 500" must hold at every step, "never wood == 0" is its '
      + 'opposite, "eventually score >= 100" must become true at some step, and '
      + '"at step 25: queue <= 3" or a bare "widgets > 50" (checked at the end) '
      + 'pin down a moment. "on average: K = 3" is judged over a batch: it '
      + 'passes when 3 lies inside the 99.9% interval of K\'s mean at the end '
      + 'of each run, so a model can be checked against an exact value. '
      + 'A pass with too few runs to tell says so and suggests a run count. '
      + 'Node labels are the identifiers, with spaces turned '
      + 'into underscores, and diagram variables and step are in scope too. '
      + 'Edit them in the Checks rail panel, where Check once runs them against '
      + 'a fresh isolated run and Check batch verifies every trial of a Monte '
      + 'Carlo batch. Checks are saved with the diagram (and as assert lines in '
      + '.econ files), so the command line can run the same suite with node '
      + 'cli.js economy.json --check, or ad hoc ones with --assert "always '
      + 'gold < 500". A failing check exits with code 2, which makes a broken '
      + 'economy fail CI. With --runs every trial is checked, and --pass-rate '
      + '95 tolerates rare unlucky runs.',
  },
  {
    id: 'econ-module', category: 'Economy as code', title: 'Export as JS module',
    keywords: 'codegen standalone javascript embed ship game engine module npm node dependency free',
    body: 'Export as JS module in the File menu compiles the current diagram, '
      + 'the simulation engine and a small API into one dependency-free '
      + 'JavaScript file. Drop that file into your game or tool and the '
      + 'balanced economy you designed here is the economy you ship, not a '
      + 'reimplementation of it. The module works in Node and the browser: '
      + 'createEconomy() returns a handle with step(), run(), get(), set(), '
      + 'fire() for interactive nodes, values() and onStep(), plus seed and '
      + 'parameter overrides. The same file comes out of the command line with '
      + 'node cli.js economy.json --emit economy.module.js. Formulas need '
      + 'math.js through a global math object. Without it the module throws an '
      + 'error the first time it evaluates a formula.',
  },
];

// Expose for non-module browser scripts and the headless test harness.
if (typeof window !== 'undefined') window.KB_ARTICLES = KB_ARTICLES;
if (typeof module !== 'undefined' && module.exports) module.exports = { KB_ARTICLES };
