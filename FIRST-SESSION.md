# Your first Deflate session on a Mac

**Your job today** is to change one decision the app makes and explain whether it got better. You’ll pick up Git, Python and a little economics along the way.

If you're on your phone, read [Helium in one café](HELIUM.md) first. Do the steps below on your Mac. Each numbered section ends at a safe stopping point.

## 1. Get your copy

1. Open [Deflate on GitHub](https://github.com/richrichwang/deflate). The **Code** button shows its HTTPS address.
2. Open [VS Code](https://code.visualstudio.com/) on the Mac. Press **Command + Shift + P**. This searches for actions. Type **Git: Clone**, select it, paste the address below and press Return.

   ```text
   https://github.com/richrichwang/deflate.git
   ```

3. Complete GitHub sign-in in the browser if asked. Pick a **parent folder** like Documents or a folder called Projects. Git creates Deflate inside it. Choose **Open** when cloning finishes. Trust the folder after checking that it is your clone.
4. On the left, look for `dist`, `practice`, `pipeline` and `tests`. Choose **Terminal → New Terminal** from the Mac menu bar. Type each command separately and press Return.

```sh
git status
python3 --version
python3 practice/lesson.py
```

**Check** · Look for `On branch main`, Python 3.9 or newer and `Trace one hotspot · Atlas`. You just ran the project on your own machine. Keep this terminal for commands.

<details>
<summary>Stuck on setup?</summary>

- **No Git: Clone** — In the Mac Terminal app, run `git --version`. If macOS offers command line tools, install them and reopen VS Code. You can also [install Git](https://git-scm.com/download/mac). Check the built-in Git extension is enabled.
- **Repository not found** — Check the GitHub account shown in VS Code’s Accounts menu. Verify that visiting the link above shows the files. Use the same account for the clone. Never paste passwords or access tokens into an AI chat.
- **No Python or version too old** — Use the [macOS Python installer](https://www.python.org/downloads/macos/), then reopen VS Code.
- **File not found** — Run `pwd` and `ls` to see where the terminal is and what it contains. Open the folder that contains `practice` and `dist`, then start a new terminal.
- **You cloned before all the files arrived** — If `git status` is clean on `main`, use `git pull --ff-only`. A clone already has Git set up.
- **Already cloned** — Use File → Open Folder and pick your existing Deflate copy next time. Skip downloading the ZIP. You won't need the `code .` shortcut.

</details>

## 2. Play on your computer

Click the **+** in the terminal panel to make a second terminal. Type this command there and leave it running.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Python serves the files inside `dist` to this computer. Open [127.0.0.1:8080](http://127.0.0.1:8080/) in your browser. If port 8080 is busy, use 8081 in both places. Press **Control + C** in the server terminal when you want to stop.

**Check** · Under Challenge, choose Round 1. Pick five sites by hand. Write down the one you trust least and why. Lock your picks. What percentage of next week’s traffic did your five capture? Leave one other round unseen for the experiment.

## 3. Get one coding assistant working

VS Code is the editor. Git saves versions on your computer. GitHub holds a remote copy. The terminal lets you run commands inside the project. A coding assistant can read the same files you’re reading and propose changes.

Use **one** of these to start. You can do the whole lesson without either.

- **Codex** — Press **Command + Shift + X** in VS Code. Search for **Codex** from **OpenAI**. Install the [official extension](https://developers.openai.com/codex/ide/) and open its sidebar. Sign in with your ChatGPT account if offered. Use the local project. If the icon is hidden, open the Command Palette and run **Codex: Open Codex Sidebar**.
- **Claude Code** — If you already use it, install the [Anthropic extension](https://code.claude.com/docs/en/vs-code) in the same Extensions panel instead. Claude Desktop’s Code tab can also work with a local folder. Choose this same clone.

If an account lacks access, skip the assistant for today. No API keys, command-line AI installation or extra integrations are needed. For planning, chatting in the browser or desktop app is fine. For an edit, keep the file, terminal result and change review side by side.

**Your first prompt**

> Read practice/my_strategy.py and the pick function in practice/lesson.py. Explain the path of one hotspot through those functions with five made-up numbers. Ask me one prediction question and wait. Give me one hint at a time. Do not edit files, run commands or give me the solution.

**Check** · Point to the line that limits your rule to 14 days. Explain what would go wrong if it got to see all 21.

## 4. Make the first change yourself

Return to the first terminal. Start a branch, a separate line of work that leaves `main` untouched.

```sh
git switch -c learn/three-days
```

Open [practice/my_strategy.py](practice/my_strategy.py) with **Command + P**, the file search. The app gives `rank` one hotspot’s list of daily traffic readings, oldest first. It expects a number back. The highest five numbers win.

```python
return days[-1]
```

The current rule cares only about yesterday. A sold-out game could send that one day through the roof. Would a three-day total make a better prediction?

1. Pretend `days = [2, 8, 3, 6, 1]`. Predict `days[-1]` and `days[-3:]` on paper. The first selects a value. The second slices a list.
2. Change **only** the return line so it adds the last three values. Keep four spaces before `return`. Press **Command + S**.
3. Run the check. If you get a hint, try another edit.

```sh
python3 practice/check.py
```

**Check** · Aim for `4/4 passed`. This verifies the arithmetic. You still need to test the idea. [Open the practice lesson for more hints and a folded solution](practice/README.md).

## 5. Put your rule in the app

```sh
python3 practice/lesson.py --export
```

Refresh your local tab. Select **Round 2** and choose **Quick pick → My Python rule**. If a round is locked, select **Replay round**. The export writes five IDs per board to `dist/my-rule.js`. The browser reads those IDs. Python runs in your terminal.

Before you lock in, write down which should win, your last three days or the prior seven days. Reveal your score. When you're ready to see all six outcomes, run the following.

```sh
python3 practice/lesson.py --grade --all
```

**Check** · Read the plus or minus sign as the gap from the seven-day strategy in **percentage points**. Record one win, one loss if present, and the mean. A rule can pass every code check and still make worse picks. All boards share the same week.

## 6. Send the change to GitHub

In your first terminal, review what changed.

```sh
git status --short
git diff -- practice/my_strategy.py
```

A red minus marks the old line. A green plus marks the new one. Expect the exported file to have changed too. Choose just your Python rule for the snapshot.

```sh
git add practice/my_strategy.py
git diff --cached
```

**Check** · Only the Python change should be staged. Press `q` to exit the diff if needed. Then save the staged change locally and upload this branch.

```sh
git commit -m "Rank hotspots by three days of traffic"
git push -u origin learn/three-days
```

If Git asks for your identity, set the author name and email for this repository. Replace both placeholders first. You can use your [GitHub no-reply email](https://github.com/settings/emails). Repeat the commit if it failed.

```sh
git config user.name "Your name"
git config user.email "Your GitHub commit email"
```

Visit [Deflate](https://github.com/richrichwang/deflate) and select **Compare & pull request**, or go to **Pull requests → New pull request**. Base is `main`, compare is `learn/three-days`. Write your hypothesis, result and one limitation. Click **Create pull request** and review **Files changed**.

**Decision** · Would you adopt this rule? If yes, merge the pull request and confirm. If the data changed your mind, leave the experiment on its branch and write why. A negative result still teaches you something.

The export is temporary. Inspect it with `git diff -- dist/my-rule.js`. If it contains only generated picks that you’re finished with, `git restore -- dist/my-rule.js` discards those local picks and resets the button. You can regenerate them on the experiment branch. Keep any manual edits you need. With a clean `git status`, return to the shared branch.

```sh
git switch main
git pull --ff-only
```

A push uploads commits. A merge combines branches. Deployment is a separate step. This repo has no automatic deployment configured for the original hosted demo.

## Next session

Try the [reward experiment](HELIUM.md#try-the-policy-decision). Write your recommendation before asking AI for feedback. Then ask it to find a counterexample and suggest one test you could run. A strong project story includes what changed your mind.

[VS Code cloning guide](https://code.visualstudio.com/docs/sourcecontrol/repos-remotes) · [GitHub’s first pull request](https://docs.github.com/en/get-started/using-github/hello-world) · [Project map](README.md#follow-a-number-through-the-product)
