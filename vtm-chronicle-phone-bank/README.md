# VtM Chronicle Suite — Phone: Bank

A banking app for the VtM Chronicle Phone, called **Mojave Mutual** by default (change it under the module settings). The money follows the character's **Resources** background, but players only ever see an ordinary bank.

## What players see

- **Accounts:** two accounts, **Checking** (the account name, e.g. Plus Checking ••9783) and **Savings** (Plus Savings ••7254), each with its own balance and its own activity (tap a card). Below them an "Investments" line, recent checking transactions, and anything still processing.
- **Transfer:** move money between checking and savings, instantly, both ways.
- **Cash:** a wallet for physical cash. Record cash that comes in or goes out, deposit it into checking or savings, or take it out at an ATM.
- **Pay:** type a merchant and an amount. Small payments just go through.
- **Verify this payment:** a large payment for the account asks the player to verify it. That button is really the Resources roll (below). The dice appear in Foundry chat, not on the phone.
- **Send:** send money to any player character, or to anyone saved in the phone's Contacts (SPCs included, shown by their contact name). They get a notification.
- **Activity:** the full history.

The game shows through bank language only:

| Game | In the app |
|---|---|
| Resources dots | The account name: Basic, Everyday, Plus or Premier Checking, Private Banking, Private Client |
| A roll is needed | "For your security, verify this payment" |
| Strain | A "Spending insight" card |
| Paying more than checking holds | A "Transfer from Savings" line right before the charge, out of the real savings balance; once savings is empty, a "Transfer from Investments" for the rest (Resources 1+; at 0 dots it's declined) |
| A lost dot | A notification: "Your account has changed to …" |
| Restricted by the Storyteller | "Your account is temporarily restricted" |
| No GM online | "We can't reach our servers" |

## The money table (2024 dollars)

| Dots | Net worth it stands for | Income / month | Typical checking | Starting savings | No roll below |
|---|---|---|---|---|---|
| 0 | under $1,000 | none | $150 | $0 | $100 |
| 1 | $1k to $20k | $2,200 | $1,500 | $3,000 | $100 |
| 2 | $20k to $100k | $4,500 | $6,000 | $15,000 | $1,000 |
| 3 | $100k to $400k | $8,000 | $15,000 | $50,000 | $5,000 |
| 4 | $400k to $2M | $20,000 | $60,000 | $200,000 | $25,000 |
| 5 | $2M and up | $100,000 | $300,000 | $1,000,000 | $250,000 |

Every row is editable in the Storyteller's app (Edit the money table): net worth, income, starting checking and "no roll below" for each dot. A purchase's cost rating, the Difficulty before strain, is the highest dot level whose "no roll below" the price reaches. With the defaults that's cost 1 from $100, 2 from $1,000, 3 from $5,000, 4 from $25,000 and 5 from $250,000.

A new account starts at the typical checking balance for its dots. Payday deposits the monthly income.

## The Resources roll

- A roll is needed when a purchase is **at or above** the "no roll below" for the character's Resources.
- The pool is **Finance + Resources**, against **Difficulty = cost rating + strain**. Plain d10s, no Hunger dice: 6 or more is a success, and each pair of 10s adds two more.
- **Fail:** the purchase still goes through, strain resets to 0, and the Storyteller gets a one-click "Lower Resources" card. Confirming lowers the Resources background on the sheet by one.
- **Succeed:** Resources hold, and strain goes up by one, so the next roll is one harder.

**When it happens** is a world setting, also switchable from the Storyteller's app:

- **Automatic:** the player's phone asks them to verify, and the roll happens when they tap it.
- **Storyteller prompts:** the payment shows as "processing" until you prompt a roll, let it through, or decline it.

## The Ledger (no paper trail)

Some characters never touch a bank. Flip them to the **Ledger** and the app becomes a worn notebook instead: parchment, handwriting, a "Ledger" icon with a book on the home screen.

- **Per character:** open their account on your Storyteller desk and choose *Bank* or *Ledger* under "How they keep money". **Default money style** in the module settings sets everyone who hasn't been chosen.
- **Liquid assets only:** "Cash on hand" instead of a balance, and "The stash" (bills, gold coins, casino chips, bearer bonds, loose stones) instead of savings. The tiers read Pocket change, A coffee can of bills, A shoebox of cash, A floor safe, Safe-deposit boxes under other names, Caches across the city.
- **Same rules:** the Resources roll, strain and lost dots work exactly as for the bank, in notebook words ("This'll stretch you thin. Can you scrape it together?").
- **No paper trail:** ledger money never raises `bank.large` on the Chronicle Wire, and its payments are marked as cash. The notebook works without phone signal.

## The Storyteller's side

Open the Bank on your own phone (or from Chronicle Settings in the GM Panel):

- **Waiting on you:** payments to prompt, let through or decline, and failed rolls to confirm.
- **Accounts:** every player character (and any NPC with an account) with dots, strain and balance. Open one to post a charge or deposit from any merchant, move money to or from any other character (PC or SPC), set the balance, reset it to the Resources level, reset strain, pay them, or restrict the account.
- **Payday for all** and the **money table**.

An NPC phone shows that NPC's own bank, so NPCs can pay characters.

## For macros (0.1.6)

Besides `deposit`, the api now has `charge({ actorId, amount, from, meta })` (GM only): a charge from a merchant, like the Storyteller's own
charge button. The Night Desk's timed drops use both.

## Sideways phone (0.1.7)

Turned wide, the home screen puts the balance and the Pay, Send and Activity
buttons on the left and the lists on the right. Other screens are a centred
column. Upright is unchanged.

## Checking and Savings (0.2.0, not yet tried in Foundry)

- Every account now has a real savings balance next to checking. New accounts start with the table's "Starting savings" for their dots; an account from before 0.2.0 gets that amount the first time it's opened.
- Players: two account cards, a **Transfer** button (checking to savings and back), and Checking / Savings tabs on Activity. Pay and Send always come out of checking.
- A payment bigger than checking pulls from savings first. When savings runs dry, the rest comes from "Investments" (the rest of the net worth the dots stand for), so the Resources roll still decides what a character can afford.
- Losing a dot: checking far above the new level is swept into savings (as before), and savings far above it is moved out to investments, out of reach.
- Storyteller: Checking and Savings on the account page, charge or deposit into either, set both balances, "Reset to Resources" resets both, and the money table has a Starting savings field per dot.
- Ledger characters: savings is **The stash**, a real amount of cash put away; Transfer reads **Stash**. Past the stash they "sell off valuables through a fence".
- `api.summary()` adds `savings` and `savingsText`; `api.deposit()` and `api.charge()` take `account: 'savings'`.

## Physical cash (0.3.0, not yet tried in Foundry)

- Bank characters get a **Cash in wallet** card. Its screen records cash: *Got cash* (winnings, a bribe, a job), *Spent cash* (no card, no roll), *Deposit* to checking or savings, and *Withdraw (ATM)* from checking. A note says who it was from or for.
- Cash has its own tab on Activity. Cash coming in is posted to the Chronicle Wire as `bank.cash`, cash spent as a cash `bank.purchase`. A cash deposit or withdrawal at or above the paper-trail threshold raises `bank.large`.
- A restricted account can't deposit or withdraw, but cash can still come in and go out.
- Ledger characters: their "Cash on hand" already is their cash. Tapping it opens the same screen with *Came in* and *Paid out*; the Stash button puts it away.
- Storyteller: the account page shows the wallet, charges or deposits can go to Cash (handing over an envelope), and the wallet can be set directly.

## Bills from Lifestyle (0.4.0, not yet tried in Foundry)

- New op `bill` and `api.payBill({ actorId, payee, amount, meta, from })` for the Lifestyle app (vtm-chronicle-phone-lifestyle). A player may ask for their own character; it runs on the lead GM.
- From checking, topped up from savings when short; from savings only; or from the cash wallet. Bills never sell investments and never need a Resources roll. Not enough money (or a restricted account): a declined line on Activity and `status: 'declined'`.
- Bills post no wire event (so rent doesn't count toward a spending spree); Lifestyle posts its own when a bill goes unpaid.

## Payday (0.4.1, not yet tried in Foundry)

- `api.payday({ actorIds?, month, skipPaid, meta })` (GM): the same monthly income as "Payday for all". Lifestyle 0.2.1 calls it on the payday you set there (off by default).
- Each account remembers the chronicle month it was last paid (`paydayMonth`). The Storyteller's Payday buttons mark that month too, so the automatic payday never pays the same month twice. The buttons themselves still pay whenever pressed.

## Your own pay amount (0.4.2, not yet tried in Foundry)

- On a character's Storyteller account page, **Monthly pay** sets what Payday puts in their checking. Leave it empty to use the money table for their Resources dots; 0 means they get no pay. The Payday button shows the amount it will pay.
- Stored as `pay` on the account (null = money table). `api.payOf(actor)` and `api.setPay({ actorId, pay })` (GM) for other modules.

## Under the hood

- Each account is a flag on its Actor (`flags.vtm-chronicle-phone-bank.account`): `balance` is checking, `savings` the savings balance, `cash` the wallet (0.3.0); transactions with `acct: 'savings'` or `acct: 'cash'` belong to those, the rest to checking.
- Every change runs on one client: a GM's own, or the lead GM's for a player (over the module socket), so a transfer between two characters is never half done.
- Chronicle Wire events: `bank.purchase`, `bank.transfer`, `bank.deposit`, `bank.pending`, `bank.large` (at or above the paper-trail threshold, $10,000 by default, bank accounts only), `bank.resourcesRoll`, `bank.resourcesLost`, `bank.frozen`.
- Tests: `node tests/bank-test.mjs`.

## Not in this version

Cards and cash, ATM trails, Payday at Dawn through Night Desk, Nightfeed sponsorship deposits, casino markers, a Debts view with boons, a coterie account, and the spending trail on Maps. See the design doc for the plan.

## Kept out of the Chronicle (0.4.3, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
