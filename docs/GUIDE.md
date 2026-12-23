# Build your first model

A small shop: a truck restocks it, customers buy from it, and sometimes the shelf is
empty. You will build it, watch it run, measure how often it runs dry and let the app
find the restock that fixes it.

Open the [app](http://zntznt.com/simulations/) and close the welcome to get an empty
canvas.

## 1. Place three nodes

In the strip on the left, click **Source**, then click the canvas. Click **Select**,
click the new node and set its **Label** to `Truck`.

Do the same with a **Pool** called `Shop` and a **Drain** called `Sold`.

- A **source** makes things.
- A **pool** holds them.
- A **drain** uses them up.

## 2. Connect them

Click **Resource**, then drag from Truck to Shop. Click it again and drag from Shop to
Sold. Resources will move along these wires.

![Truck, Shop and Sold, joined by two wires](img/1-nodes.webp)

## 3. Give it numbers

Start with a number you will want to change later. Click **Params** on the right, then
**+ Add parameter**. Name it `restock` and set it to `2`.

Now the wires. Click the wire from Truck to Shop:

- Under **Rate**, choose **Formula** and type `restock`.
- Under **Timing**, set **Chance %** to `50`. The truck shows up every other step on
  average.

![The wire's settings: a formula rate and a 50% chance](img/2-rate.webp)

Click the wire from Shop to Sold, choose **Dice** and type `1d3`. One to three customers
come each step.

Last, click Shop and set **Starting amount** to `6`.

## 4. Watch for an empty shelf

With Shop still selected, scroll down to **Milestone**, switch it on and set it to
`<=` and `0`. A milestone watches for a value without stopping the run.

Click an empty part of the canvas and set **Run seed** to `guide`. With the same seed you
get the same luck, so your numbers will match these.

Press **Run** to see it move. When you have seen enough, press **Reset**. Then click the
step counter, type `24` and press **Jump** to land on step 24 exactly.

![Step 24: the shop's milestone panel](img/3-run.webp)

The light on Shop shows its milestone: dark before it is reached, bright while it holds
and dim after. The panel says when the shelf was first empty, how many steps it was empty
and the longest stretch in a row.

## 5. Run it many times

One run is one roll of the dice. Open **Analysis**, choose **Batch, sweep, find a setting
and sensitivity**, and set 300 runs, 50 steps and the seed `guide`. Press **Run batch**.

![300 runs: the milestone table, the spread of outcomes and the stock over time](img/4-batch.webp)

Every run has an empty shelf at some point, and it is empty for about a third of the time.
That is a real problem, not bad luck.

## 6. Find the setting that fixes it

In the same window, under **Find a setting**, ask for `Shop <= 0 reached (%)` to be **at
most** `25`, by changing `restock` from `1` to `12`. Press **Find**.

![The answer: a restock of 6 just meets it, 7 clearly does](img/5-find.webp)

A restock of 6 just meets the target, and 7 clearly does. The curve shows why going much
higher hardly helps: the truck still misses half its trips, and a bigger load cannot make
up for a string of missed ones.

Press **Apply** next to the 7 and close the window. Your model now uses it. Ctrl+Z takes it
back.

## Where to go next

- **Library** has bundled examples, from a barter market to a four-tier factory.
- The **?** next to any setting opens the guide on that topic.
- [How the simulation works](CONCEPTS.md): what happens in a step, and in what order.
- [Recipes](RECIPES.md) for common situations.
- [Models as text](ECONOMY_AS_CODE.md), to run and test them from the command line.
