# Deflate · Your first strategy

**Goal in 15 minutes** — Write one line of Python, predict which five hotspots will win grants, and test your idea on a week you haven't used to choose them. If you want a blind playthrough, try the first round in the app before grading your strategy.

## 1. Start on your Mac

Start in your [VS Code clone](../FIRST-SESSION.md) on the branch `learn/three-days`. Choose **Terminal → New Terminal**. Run these separately.

```sh
python3 --version
python3 practice/lesson.py
```

Use Python 3.9 or newer. The exercise uses only the standard library. If you see a file path error, run `ls` and check that both folders appear.

To play locally, start a second terminal in that folder and run the following. Visit [the local app](http://127.0.0.1:8080/) and use **Control+C** in the second terminal to stop it.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

## 2. Trace a real hotspot

The script prints two weeks of readings for one site. One number represents one day's traffic in bytes. Add the final three numbers by hand. Divide by one billion to convert bytes to decimal GB.

In the terminal run `python3`, then type these expressions one at a time. The tiny example uses made-up GB values. Predict each result before pressing Return.

```python
days = [2, 8, 3, 6, 1]
days[0]
days[-1]
days[-3:]
sum(days[-3:])
```

The first item is at index 0. A negative index counts backward. The colon in a slice lets you take a range. Try replacing the example list with the actual seven values from days 8–14. Compare the three-day total with your handwritten answer. Enter `exit()` to get back to the shell.

## 3. Change the product yourself

Open `practice/my_strategy.py`. The last line ranks each hotspot using its most recent day. The program gives 20 simulated HNT to each of the five highest-ranked sites. HNT is Helium's token. No money moves.

1. Note which sites your rule and the prior-week rule chose differently.
2. Replace the return line so a site's score is the sum of its last three days. Use the same indentation. Save with **Command+S**.
3. Run `python3 practice/check.py` for feedback on the three-day rule. Then run `python3 practice/lesson.py` again. Which sites moved into your five? Write down whether you expect this rule to beat the prior-week rule and why.
4. Run `python3 practice/lesson.py --export`. This calls your function with the visible readings of every site and puts the winning IDs in `dist/my-rule.js`. Reload the **local** page, then choose **My Python rule** under Quick pick. On a narrow display, tap **Review picks** first. The private hosted version does not change. If the round was locked, choose **Replay round** first.
5. Reveal the outcome in your browser, or use the terminal command below.

```sh
python3 practice/lesson.py --grade
```

Your score is your five sites' traffic divided by all 20 sites' traffic in days 15–21, multiplied by 100. A score of 42% against 37% is a lead of 5 percentage points. The grants are hypothetical. The score measures how well you predicted traffic.

<details>
<summary>Check your line after trying it</summary>

```python
    return sum(days[-3:])
```

For the sample list, that gives 10. If you accidentally return a list, wrap the slice in `sum()` to produce one number.

</details>

## 4. Investigate a better rule

Does a sudden spike make a site look better than it is? Try scoring a site on the last seven days after removing its busiest day. Hint — `max()` finds the largest number. Freeze your answer before revealing the other boards.

```sh
python3 practice/lesson.py --grade --all
```

This reveals every round's scores. Treat the first board as practice. Several boards from the same dates can share a traffic pattern. An improvement here needs another time period to establish whether it lasts.

**Bring back three things** — your return line, the difference in percentage points and one reason your rule could fail. For a sanity check, try ranking by the prior seven days exactly. The difference should then be zero on every board.
