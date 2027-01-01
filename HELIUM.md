# Helium in one café

Imagine a café outside a stadium. At 6 p.m. every seat is taken and everyone is trying to load a ticket. The café has fast wired internet. The cellular network is congested. **Could a carrier pay to use some of that extra Wi-Fi capacity?**

That is the part of Helium that Deflate studies.

## Follow a single phone

1. **An operator supplies the hardware.** A café owner or installer connects a compatible Wi-Fi radio, called a hotspot, to power and an internet connection. The operator pays for equipment, installation and upkeep. The hotspot still needs a way to reach the internet.
2. **A carrier brings users.** A phone on a participating plan can automatically join an eligible Wi-Fi network. A standard called Passpoint helps compatible phones authenticate without asking for the café password. Sending that traffic over Wi-Fi is called **carrier offload**.
3. **Somebody measures the work.** The network needs to know which hotspot served eligible traffic. Software services called **oracles** process reports from outside the blockchain and calculate rewards. Verifying the physical service is a separate problem from recording a payment.
4. **The operator can earn HNT.** Rewards depend on the network rules and qualifying use. The phone owner can keep using an ordinary mobile plan. They don’t have to buy a token to load a ticket.

A community of independent operators builds physical infrastructure and gets rewarded for contributing. That is what people mean by **DePIN**, short for decentralized physical infrastructure network. Helium also has an **IoT** network using LoRaWAN, a long-range, low-power radio technology for small messages from sensors and trackers. Deflate uses only the Mobile side.

## Where the crypto fits

| Piece | Job |
|---|---|
| HNT | Helium’s transferable token. Operators can earn it. Its dollar price can move. |
| Data Credits or DC | Fixed-value units used to pay for network use. Each represents $0.00001, so 100,000 DC represents $1. |
| Burning | HNT is taken out of circulation to create DC. At an illustrative $2 per HNT, burning 1 HNT creates 200,000 DC. At $4 it creates 400,000 DC. Those prices are made up for the example. |
| Solana | The blockchain Helium uses for token operations and program state. A blockchain is a shared ledger whose network checks and orders transactions. |
| Oracle | Software that brings outside measurements into the reward system. The ledger alone cannot observe someone connecting to a café radio. |
| Wallet | Software for managing keys and authorizing transactions. Deflate needs no wallet, token purchase or signature. |

**Why separate the units?** Imagine buying a fixed amount of service in dollars. If HNT doubles in price, you need half as much HNT to create the same number of DC. The cost per DC stays the same. The dollar value of an operator’s fixed HNT grant still moves.

**Where does value come from?** Carriers have a reason to pay when offloading traffic is useful. Network usage creates demand for credits. Token rewards encourage people to install and run hardware. These are separate flows. A dollar of credits spent does not guarantee a dollar paid to that particular operator, a profitable site or a rising token price. Network rules can change, including site-specific reward multipliers.

**What is on-chain?** Solana records token operations. Wireless data travels through ordinary networking equipment. Helium publishes usage reports and reward records separately. Deflate reads those public records. It has no smart contract and moves no funds. Its crypto component is the analysis of a real token incentive system.

## The cold start problem

A carrier wants useful coverage before it brings subscribers. An operator wants paying traffic before installing hardware. A temporary grant can make early operation affordable. But paying every site equally might subsidize idle equipment. Paying strictly by traffic might give most of the money to busy sites that would stay online anyway.

**The interesting product question** is which sites would disappear without help and how much useful traffic would disappear with them. The challenge and simulator approach different parts of that question.

### Challenge · Can you pick the right five?

| Time, UTC | What you do |
|---|---|
| September 7–20, 2026 | See 14 days of actual rewarded traffic for 20 aliased hotspots. Allocate 20 simulated HNT to each of five picks. |
| September 21–27, 2026 | Reveal the seven days already recorded. Divide your five sites’ traffic by all twenty sites’ traffic. |
| Compare | A prior-week baseline picks the five busiest sites from days 8–14. If you capture 420 of 1,000 GB and it captures 370 GB, your lead is 5 percentage points. |

Traffic is measured in bytes. One decimal GB is one billion bytes. In Round 1, **Atlas** recorded 148,209,962 bytes on day 14, or about 0.148 GB. Its last three readings total 370,318,098 bytes. A high ranking depends on the other 19 sites too.

The score measures **prediction**. The grants are imaginary and the next week already happened. You cannot conclude that the grants caused more traffic. Even a perfect score wouldn’t establish that. All six rounds cover the same dates, so they are six groups of sites and one test week.

### Simulator · Which policy would you choose?

The simulator runs a different experiment. It splits a total budget of 100 simulated HNT across all 20 sites. The rule gives equal shares, pays in proportion to traffic, or caps each traffic-based grant at 15 HNT and redistributes the excess.

It reuses the 14 known days as a fixed demand scenario. Each site starts with $5. Every morning it gets a fourteenth of its grant at the assumed HNT price, then must cover its daily cost before earning a hypothetical $0.10 per GB served. If it can’t pay, it closes permanently in this model. When payouts stop after day seven, the unused tokens stay unspent.

**Work one day by hand.** Equal shares give each site 5 HNT over 14 days. At an assumed $2 per HNT that adds about $0.71 each morning. If cost is $1.25 and the site serves 3 GB, it ends day one with about $4.76. Calculate the result again with 10 GB. What changed?

## Try the policy decision

Open **Simulator → Round 1 · Open field**. Set daily cost to **$1.25** and HNT price to **$2**. Choose **Equal shares**. Compare it with **By traffic · 15% cap**. Repeat with **Stop payouts after day 7** enabled. Leave every other input alone.

Write down your choice **before** looking at the results. Would you rather keep the most sites online on day 14 or serve the greatest share of the fortnight’s traffic?

<details>
<summary>Reveal the four runs and a decision worth debating</summary>

| Policy | Payouts through | Sites online on day 14 | Traffic served over 14 days |
|---|---:|---:|---:|
| Equal | Day 14 | 8 | 97.91% |
| Capped | Day 14 | 7 | 92.56% |
| Equal | Day 7 | 4 | 91.07% |
| Capped | Day 7 | 6 | 90.96% |

With early cutoff, the cap keeps two additional sites alive while giving up roughly 0.11 percentage points of traffic. Would coverage at two more sites justify that loss? The model gives you no locations. Two nearby radios might serve the same block, and one isolated site might be essential. A site count is only a rough proxy for coverage.

</details>

The price, cash reserve, costs and per-GB income are assumptions. The model uses the whole known fortnight to set weights, so it is a stress test. Demand cannot move to another radio when a site shuts down. Use the results to design a better question. Real evidence of a grant’s effect would require a credible comparison, such as a randomized pilot among similar eligible sites.

## How to audit the numbers

- [Data acquisition](pipeline/source.py) reads pinned snapshots of public tables. A snapshot is a saved version of a data set.
- [Cleaning](pipeline/ingest.py) matches hotspot and UTC day across two tables. A reported zero means zero observed rewarded bytes. A missing report means unknown.
- [Usage](pipeline/README.md) comes from `hotspots.usage_stats` and its `rewarded_bytes_transferred_total` field. The reward table `rewards.data_transfer` has a separate `rewardable_bytes` count. The two differ for 208,821 of 256,499 matched site-days in this sample. Their names alone cannot tell you why.
- Transfer payouts come from `dc_transfer_reward`. In this period the unit is a **bone**, one hundred-millionth of an HNT. For example, 25,000,000 bones means 0.25 HNT. Missing payouts are shown as unknown.
- [Board generation](pipeline/rounds.py) selects candidates with complete history and positive traffic. It rejects boards with missing future measurements. This favors consistent reporters. [The browser](dist/engine.js) scores the saved rounds. The Python rule sees only the first 14 values even though all 21 are in the file.

**Your next research question** · Does the winning policy change on a second, later week? Choose the metric and freeze the rule before looking. Comparing a fresh week is stronger evidence than tuning the same week repeatedly.

### Primary sources

[Helium networks](https://docs.helium.com/) · [Mobile hotspots and offload](https://docs.helium.com/mobile/5g-on-helium/) · [HNT and Solana](https://docs.helium.com/tokens/hnt-token/) · [Data Credits](https://docs.helium.com/tokens/data-credit/) · [Oracle and reward programs](https://docs.helium.com/network-data/solana-data/) · [Mobile data catalog](https://docs.helium.com/network-data/mobile-network-data/) · [Site multipliers](https://www.helium.com/blog/hip-150-higher-earnings)

[Start your first coding session](FIRST-SESSION.md) · [Back to Deflate](README.md)
