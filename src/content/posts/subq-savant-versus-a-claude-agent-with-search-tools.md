---
title: "SubQ Savant Versus a Claude Agent With Search Tools: Findings, Cost, and Time"
pubDate: 2026-12-16
description: "I ran the same 12 questions on the same code through SubQ Savant's single large prompt and through a search-only Claude Code agent on two models. This post compares what each one found, what it cost, how long it took, and how far you can trust the review."
author: Schalk Neethling
tags: [ ai, tooling ]
standardSite:
  publish: true
  documentAtUri: at://did:plc:brimpw7k46xczmr4pqst45df/site.standard.document/3n4smzlkbqc2n
---

In [A Whole Codebase in One Prompt](https://schalkneethling.com/posts/a-whole-codebase-in-one-prompt-with-subq-savant/), I put one of my projects into a single prompt for SubQ Savant and asked it 12 kinds of questions. I ended that post by saying what was missing: a comparison. I never gave the same questions to an agent with search tools on the same code, so I could not say whether Savant, a model with a 4-million-token context window, found anything such an agent would have missed.

This post is that comparison. I ran the same 12 questions on one commit of the same project three ways: through Savant's single prompt, through a search-only Claude Code agent on Claude Sonnet 5.5, and through the same agent on Claude Haiku 5.5. Then I ran every finding from all three through one review; I tested every predicted gap in the tests, and I manually checked 20 findings. The short version: Savant found the most for the least amount of money, took far longer \*, and was the only one of the three to report findings the code contradicts, six of its 117, though a separate review batch may explain part of that. 

> \* SubQ's service was under heavy load during the run, so some of the slowness likely came from the load, not from a general trait of SubQ or Savant

What I did not expect is how little the three overlap.

> **Note**: A quick word on what I tested before going further. Savant is `subq-savant-1.4`, run on December 4, 2026. The agent is Claude Code 2.1.333 in its non-interactive mode, run on December 3, 2026, once with `claude-sonnet-5-5` and once with `claude-haiku-5-5`, both at `high` effort. Savant ran at max effort, except for one pass that I describe below. All three read the same snapshot of one commit of one of my open-source projects, with no uncommitted changes. The harness lists the commit's files through Git and skips anything in the project's .gitignore, dependencies, build output, lock files, and files over 512 KB, among other things. That left 850 files, written in JavaScript and TypeScript, which the API counted as about 2.68 million input tokens. The agent could search and read those files and nothing else: it could not run code or tests, read Git history, start other agents, or reach the web. A real Claude Code session can do all of those, so this post compares Savant with a search-only agent, not with Claude Code as you would normally use it. As in the first post, I removed project, file, and function names, and I show counts only for the `untrusted-input` pass, because some findings describe security-related problems that are not fixed yet.

## What the First Post Left Open

The first post identified four gaps that limited what I could conclude from the results. Here is how I addressed each one.

| Gap in the first post | What changed in this one |
| --- | --- |
| There was no baseline | The same 12 questions went to a search-only agent on two models |
| Only 28 of 117 findings were reviewed, all from one pass | All 283 findings from the three sources were reviewed |
| The 35 mutant predictions (predicted gaps in the tests) were never tested | All 101 predictions were run against the project's tests |
| The runs mixed two snapshots of the code | Every source read one pinned commit |

The last row needs an explanation. The first post's runs happened on different days, and the code changed between them. I couldn't reliably match the old runs to a commit, so I didn't reuse them. I ran Savant again on the pinned commit, which is why its numbers here differ from the first post's.

## One Commit, Three Sources, One Review

How do you make a single large prompt and a searching agent comparable? The two work so differently that most of the effort went into making sure they answered the same question about the same files.

The harness ([the small command-line tool from the first post](https://github.com/schalkneethling/savant-harness)) packs the project into one bundle for Savant. For the agent, it unpacks that same bundle into a folder, so the agent sees the same 850 project files Savant saw, with the same exclusions, and no `.git` directory. Each of the 12 questions, which I call passes, uses the same task text for both, word for word. Only the sentences in the instructions that say where the code is and how to cite a line differ. Each source answers every pass twice, in the same JSON schema.

The agent runs through Claude Code with three tools: read a file, search file contents, and list files by pattern. I asked for a second model, Haiku 5.5, because its list price per token matches Savant's, making it the closest like-for-like price comparison. Claude Code wrote the agent runner and ran the experiment; the design decisions and the manual check are mine.

From there, all three sources go through the same steps:

1. **The quote check.** Every finding must quote the lines it cites. The harness looks for each quote in the cited file.
2. **A source-hidden review.** A reviewer on Claude Opus 5.5 reads each finding against the code and tries to disprove it, without being told which source reported it. It rates each finding as confirmed, partly right, or wrong, and says whether the claimed severity is right, too high, or too low.
3. **Matching.** Separate runs of Claude Opus 5.5, each without the other's context, read pairs of findings from two sources and decide whether they describe the same defect. Only "the same defect" counts as a match. "Related" does not.

I chose Opus for the review so neither agent would grade its own model's work. All reviewers are still models, which is why I included a manual check near the end of this post.

## The Headline Numbers

Here is what the three sources returned for the same 12 passes on the same commit.

|  | Savant | Sonnet 5.5 agent | Haiku 5.5 agent |
| --- | --- | --- | --- |
| Findings | 117 | 86 | 80 |
| Confirmed by the reviewer | 88 (75%) | 63 (73%) | 74 (93%) |
| Partly right | 23 | 23 | 6 |
| Wrong | 6 | 0 | 0 |
| Severity lowered by the reviewer | 42 | 27 | 22 |
| Requests completed | 26 | 553 | 1,321 |
| Cost | $2.83 billed, plus failed attempts | $15.17 (estimate) | $11.90 (estimate) |
| Request time | 577 minutes | 58 minutes | 128 minutes |

The findings, verdict, and severity rows leave out the mutants pass, whose 101 predictions were tested against the project's tests instead; they have their own section below. The request, cost, and time rows cover every pass, including the mutants pass and, for Savant, the marker check.

Savant reported the most findings and had the most confirmed, for about a fifth of what the Sonnet agent cost. It also took about ten times as long, and it is the only source with findings the reviewer rated wrong: six of them, where the code does not do what the finding says. I reviewed its findings in separate batches, so I cannot rule out that this affected the count.

Two of these numbers need a caveat before you compare them.

Savant's cost is a minimum. The service cut off several of its requests partway, and the harness sent them again. The API reported no token usage for the cut-off attempts, so I do not know what they cost. My estimate is between $0.50 and $2 on top of the $2.83.

The agents' cost is an estimate, as I said in the first post. They ran on my Claude subscription, which does not bill per token. The figure is what an API customer would pay for the same token counts at [Anthropic's list prices](https://platform.claude.com/docs/en/about-claude/pricing). Part of it comes from Claude Code's system prompt and tool definitions, which are sent with every request.

Savant's 26 requests are the ones that finished. Counting the 8 the service cut off, it sent its large prompt at least 34 times.

## A Fair Reading of Savant's Time

Is 577 minutes how long Savant takes? Not on a normal day, and it would be unfair to leave the number in the table without saying so. SubQ's service was under heavy load while I ran this. Requests at `max` effort were cut off partway; the harness resent them, and each cut-off attempt counts toward its sample.

The 26 samples are the 24 planned ones (12 passes, twice each) and 2 samples of a short check, run only on Savant, that it reads the whole prompt; each took about 11 seconds. They show the effect. Half of them finished in under 18 minutes. Four took between 52 and 91 minutes, and those four account for almost half of the total.

| Samples | Count | Minutes |
| --- | --- | --- |
| Under 30 minutes | 22 | 301 |
| 52 to 91 minutes | 4 | 276 |

If those four had taken the median of about 17 minutes each, the total would be about 370 minutes, a little over six hours. That is an estimate. The harness records one duration per sample, not one per attempt, so I cannot separate the time lost to cut-off attempts from the time of the successful attempt.

The result's direction does not change: at about six hours, Savant would still be about six times slower than the Sonnet agent. One structural difference remains as well. The agent's samples are independent, so they could run side by side, and the longest single one took 6 minutes for Sonnet and 9 for Haiku. Savant's requests need to follow each other to benefit from the cache discount (the service charges less for input it has already seen in a recent request), which is most of why it is cheap.

## They Do Not Find the Same Things

This is the result I did not expect. You might assume, as I did, that three capable models asked the same questions about the same code would mostly report the same problems, with the stronger one finding a few more. That is not what happened.

| Comparison | First source's findings also reported by the second | Second source's findings also reported by the first |
| --- | --- | --- |
| Savant and the Sonnet agent | 24 of 117 | 24 of 86 |
| Savant and the Haiku agent | 24 of 117 | 22 of 80 |
| The Sonnet agent and the Haiku agent | 37 of 86 | 35 of 80 |

Only 24 of Savant's 117 findings were also reported by the Sonnet agent, and 24 by the Haiku agent. 32, a little over one in four, were reported by at least one of them. The two agents agree with each other more often than either agrees with Savant: about 43% of the time, against 21% to 28%.

What does that mean for the question the first post could not answer? To put a number on it, I grouped the reports that the matching step judged to be the same defect. A source counts as having found a defect only when the reviewer confirmed its own report in that group.

| Pair | Distinct confirmed defects | Found by the first | Found by the second | Found by both |
| --- | --- | --- | --- | --- |
| Savant and the Sonnet agent | 127 | 81 (64%) | 57 (45%) | 11 |
| Savant and the Haiku agent | 138 | 82 (59%) | 70 (51%) | 14 |
| The Sonnet agent and the Haiku agent | 105 | 55 (52%) | 67 (64%) | 17 |

So the large prompt did find things the agent missed: 70 defects where only Savant's report was confirmed. The Sonnet agent had 46 where only its report was confirmed. Just 11 had a confirmed report from both, so running both found about 1.6 to 2.2 times as many confirmed defects as either one alone.

A likely reason is that both agents search, so they end up in the same files, while Savant reads everything at once. I have not tested that explanation, so treat it as a guess.

There is a second reason, and it limits how far these tables go. Each source ran every pass twice, and I checked how often its own two samples agreed: both samples reported the same finding for 9 of Savant's 117, 19 of Sonnet's 86, and 12 of Haiku's 80. This count uses a stricter rule than the overlap between sources. Two samples count as the same finding only when their first cited line is in the same file and within 3 lines of each other. The overlap between sources comes from an Opus run that decides whether two findings describe the same defect, which is a looser test. The two sets of numbers are therefore not directly comparable, so I cannot say from them how much of "only one source reported it" is variation between runs. The percentages above are also relative: they measure each source against what a pair found together, not against every defect in the code.

## Which Questions Suit Which Approach

Do some kinds of questions favor the large prompt? The table shows each pass's findings, followed in parentheses by the reviewer's verdicts: confirmed, partly right, or wrong. The first post lists the question behind each pass. The table has 11 of the 12 passes, because the mutants pass has its own section below.

| Pass | Savant | Sonnet 5.5 agent | Haiku 5.5 agent |
| --- | --- | --- | --- |
| odd-one-out | 8 (5, 3, 0) | 5 (4, 1, 0) | 4 (4, 0, 0) |
| broken-windows | 34 (27, 6, 1) | 19 (18, 1, 0) | 14 (13, 1, 0) |
| state-machines | 7 (5, 1, 1) | 10 (7, 3, 0) | 4 (4, 0, 0) |
| invariants | 10 (8, 2, 0) | 2 (1, 1, 0) | 5 (5, 0, 0) |
| untrusted-input | 3 (3, 0, 0) | 2 (2, 0, 0) | 4 (4, 0, 0) |
| contract-mismatches | 4 (1, 1, 2) | 2 (2, 0, 0) | 1 (1, 0, 0) |
| duplicated-knowledge | 11 (10, 0, 1) | 9 (6, 3, 0) | 8 (8, 0, 0) |
| failure-paths | 8 (6, 1, 1) | 8 (5, 3, 0) | 11 (9, 2, 0) |
| tests-vs-behavior | 4 (2, 2, 0) | 6 (6, 0, 0) | 9 (9, 0, 0) |
| test-level | 7 (5, 2, 0) | 6 (4, 2, 0) | 4 (3, 1, 0) |
| architecture | 21 (16, 5, 0) | 17 (8, 9, 0) | 16 (14, 2, 0) |

Savant leads by the widest margin on `broken-windows` and `invariants`. Both ask where the code departs from its own standard, and to answer that you first have to know what the standard is across the whole codebase. That is what the first post argued a large context window is for, and these two passes support it.

The agents lead on `tests-vs-behavior`. A test and the code it covers usually sit in two files, and a search finds two files easily.

Savant's weakest pass is `contract-mismatches`: two of its four findings are wrong. It is also the one pass I had to run at `high` effort, because at `max` the requests kept getting cut off. The lower effort may explain part of that result.

One more detail from the `architecture` pass. Only 9 of Savant's 21 findings there quoted code the harness could find in the files, against 16 of 17 and 16 of 16 for the agents. The reviewer still confirmed 16 of the 21, so the claims held, but a reader of the report cannot go from those findings to the evidence.

## Where the Money Went

Why does an agent that reads only a few files at a time cost four to five times more than a prompt that holds all 850? The answer is in how often each one sends its context.

|  | Savant | Sonnet 5.5 agent | Haiku 5.5 agent |
| --- | --- | --- | --- |
| Requests | 26 | 553 | 1,321 |
| Input tokens read from the cache | 58.9 million | 33.4 million | 151.9 million |
| Input tokens not read from the cache | 10.7 million | 2.1 million | 4.4 million |
| Output tokens | 2.3 million | 0.33 million | 1.34 million |

An agent works in steps. It searches, reads a result, decides what to read next, and each step is a new request that includes everything the session has gathered so far. Most of that is read from the cache at a reduced price, but you still pay for it at every step. Savant's prompt went out 26 times successfully. The Sonnet agent sent a smaller and growing context 553 times. For the Sonnet agent, the largest part of the bill is writing new context to the cache: 2.1 million tokens at the 1-hour cache-write rate come to $8.49 of the $15.17.

Haiku is the result that surprised me most. Its base price per token matches Savant's, so I expected it to be the cheapest option. It cost $11.90, about 78% of what Sonnet cost. It took 2.4 times as many requests as Sonnet to finish the same passes, and Anthropic charges a higher rate for Haiku prompts above 100,000 tokens, which its later steps in a session exceeded. A lower price per token did not mean a lower bill. Cost per confirmed finding gives a different result. The Haiku agent's estimated $11.90 produced 74 findings the reviewer confirmed, about $0.16 each. The Sonnet agent's estimated $15.17 produced 63, about $0.24 each. Savant's $2.83 produced 88, about $0.03 each, not counting its failed attempts.

## The Mutant Predictions, Tested

One of the 12 passes asks for mutants: small changes to the code, such as flipping a comparison, that the model predicts no test would catch. The first post reported 35 such predictions and admitted that none had been tested. This time I tested every prediction from the new runs, 101 in all. The first post's 35 were made against older code, so I did not test them.

For each prediction, the harness applies the change to a copy of the project at the pinned commit, runs the project's test suite, and restores the file. If the tests still pass, the mutant "survived": no test caught the change, so the prediction was right and the tests may have a gap. If a test fails, the mutant was "killed": either the prediction was wrong, or the change broke the code outright. The full run took 7.5 hours on my machine.

|  | Savant | Sonnet 5.5 agent | Haiku 5.5 agent |
| --- | --- | --- | --- |
| Predictions | 24 | 42 | 35 |
| Survived | 22 | 40 | 35 |
| Killed | 2 | 2 | 0 |

In total, 97 of 101 predictions were right. All three sources are accurate at this. The mutants pass is the most directly useful of the 12, because each prediction names a specific line and a specific assertion to check. One limit applies: a mutant can survive because the change does not alter behavior, which says nothing about the tests, and I did not check whether any of the 97 survivors does that. A survivor is a candidate gap in the tests, not a confirmed one.

It would be a mistake to read the survival rates as a ranking, though. The sources aimed at different code. Of Savant's 24 predictions, 19 were in the project's largest and most heavily tested package. Of Haiku's 35, 25 were in a group of small packages with far fewer tests, where gaps are easier to find. The two agents picked the same line 17 times; Savant shared 3 lines with Sonnet and 1 with Haiku.

## Can the Reviewer Be Trusted? I Checked 20 Manually

Every number above rests on a model's verdicts. The first post said so and admitted I had not checked any of them manually. So how often does a person agree with the reviewer?

Claude drew 20 of the 283 findings for me: 4 the reviewer had rated wrong, 6 partly right, and 10 confirmed, spread across the three sources. A plain random draw would most likely have contained no wrong findings at all, since there are only 6. I read each finding and the lines it cites without seeing which source it came from or what the reviewer had said, and gave my own verdict.

|  | Count |
| --- | --- |
| Findings where I gave a firm verdict | 16 of 20 |
| Of those, the same verdict as the reviewer | 5 |
| Findings the reviewer rated wrong or partly right, which I confirmed | 10 of 10 |

I matched the reviewer on 5 of 16. Worse, I confirmed every one of the 10 findings it had marked wrong or partly right.

Was the reviewer too strict, or was I too easily convinced? To find out, I did a second pass on the 11 findings where we differed, this time with the reviewer's reason and the lines it cited in front of me. I agreed with the reviewer on all 11.

One example shows how easily I was convinced. A finding said that a test used one version number for a tool while a configuration file used a newer one, so the two had drifted apart. That sounded like a real problem, and both version numbers appeared in the quoted lines, so I accepted it. The reviewer opened the test and found that it never reads the configuration file. It builds its own values to test the comparison logic, so the two numbers have nothing to do with each other, and nothing has drifted. I had judged whether the finding described something bad. The reviewer had checked whether the code does what the finding says.

In the one case where I was stricter than the reviewer, I was wrong for a different reason. A finding said two files import each other. I rated it wrong because one of them imports only three constants from the other. That is not how JavaScript modules work: importing one export loads and runs the whole module, so the cycle is real.

So here is what I take from the manual check. When I read a finding once without opening the code, one that sounded right looked right, and that held even for me, the person who maintains this code. The review step is where someone follows the lines a finding cites and checks what they actually do. Without it, four of these 20 findings would have gone through, even though the code contradicts them.

This part of the research also had a flaw. Each finding was shown to me as a short claim with a few quoted lines at most, and some had none. Nobody walked me through the chain of code behind it, so I had less context than the agents that produced the findings, who could read and search the whole codebase. I judged only on what the page showed, while the reviewer followed the code. With that walk-through, I might have reached a different conclusion on some of the 20. So the count of four reflects how I judge a finding without the code chain in front of me, and it could change with it. The lesson for the next research session: show each finding together with the code chain it depends on before the person reviewing it decides.

Severity is where the reviewer and I continue to disagree. Of the 20 findings I checked manually, I gave a firm severity rating on 14 and was unsure about the other 6. I rated 9 of those 14 higher than the source claimed and agreed with the source on the other 5. Across all 283 findings, the reviewer rated one higher and 91 lower. The reviewer scores each finding by itself. I score what a duplicated helper or an unexplained lint exception turns into once the pattern spreads, especially in a codebase where agents write much of the code and copy what they find. I would treat the reviewer's severity as a suggestion to be confirmed. 

Something to try in the next session: have a different agent judge the severity of each finding and say whether it agrees with the severity already given.

## What Went Wrong, and What This Does Not Show

The Savant run did not complete in one attempt. The service cut off earlier attempts, including one after 27 minutes.

I planned to review every finding the same way, but that did not fully happen. The Sonnet and Haiku findings were shuffled together and reviewed as one set. Savant's run finished later, so I ran its findings through the reviewer afterward, in batches that held only Savant's findings. The reviewer was not told the source of any finding. Still, all six findings it judged wrong are Savant's, and I cannot tell whether Savant's findings were wrong more often or whether the separate batches changed how the reviewer judged them. I checked four of those six manually, and the reviewer was right every time.

The reviewers have their own error rate. When two sources reported the same defect, the reviewer sometimes gave the two reports different verdicts: in 7 of the matched groups between Savant and the Sonnet agent. One matching run never answered "different" for any of its 58 pairs, while the other runs did so for between a sixth and two-thirds of theirs. The reviewer also confirmed one Haiku finding that understates a file's length by about 650 lines.

Beyond those, the limits from the first post still apply, and there are new ones:

- This is one codebase, in two languages, at about 2.68 million tokens.
- Each source answered each pass twice, which is not enough to cover what any of these models can find.
- The agent could only search and read. An agent that can run the tests would likely do better on several passes.
- The questions were written for a prompt that holds the whole codebase. Wording such as "every entity" may suit Savant better than an agent.
- The reviewer and the matching runs are the same Claude model and may favor findings that read like Claude's own writing.
- The results do not count defects that all three sources missed.

## Wrapping Up

On this codebase, the large prompt and the search-only agents found mostly different problems, with no clear overall winner. Savant found 70 confirmed defects that the Sonnet agent did not, and the agent found 46 that Savant did not. Savant did better on questions about where the code breaks its own conventions or rules. The agents did better at spotting mismatches between tests and the code's behavior. Results were closer on the other questions. This experiment cannot separate the effect of using different models from the effect of giving them different views of the code: Savant saw the whole codebase in one prompt, while the agents saw only what they found through search and file reads.

Which one would I use? Because SubQ's service was under heavy load and cut off some attempts, I do not think this experiment supports a firm recommendation. What it does point to, though I have not tested it, is using Savant as a first run to give other agents direction, with guidance not to limit their exploration to what the Savant report covers. If a missed defect would cost you more than running both, use both. Each found confirmed defects the other did not, and only 11 had a confirmed report from both. In every case, I would keep a review step that follows the code. In my manual check, I saw each finding with at most a few quoted lines, and four of the 20 looked right to me even though the code contradicts them.

This run taught me three things. A lower price per token does not mean a lower bill for an agent, because the number of requests matters more. A service under load changes both the time and the cost of a run in ways the token counts do not show. And reviewing in separate batches leaves doubt that a single shuffled batch would not.

If you have compared a large-context model with an agent on your own code, I would like to know whether the overlap you measured was as small as mine.

**How this work was done:** I built and wrote in collaboration with AI, mostly Claude Code. So the work described and the post itself were made through this collaboration. I hope you find both the work and the words meaningful, or at least useful. Thank you.

## Further Reading

- [A Whole Codebase in One Prompt](https://schalkneethling.com/posts/a-whole-codebase-in-one-prompt-with-subq-savant/), the first post, for the 12 passes, how the harness checks quotes, and the gaps this post set out to close.
- [The savant-harness repository](https://github.com/schalkneethling/savant-harness), for the harness and, under `runs`, the counts and token usage behind every table here. It holds no findings, for the reason given in the note at the top.
- [Anthropic's pricing page](https://platform.claude.com/docs/en/about-claude/pricing), for the list prices behind the agents' cost estimates, including the higher rate for long Haiku prompts.
- [Claude Code's documentation on running it non-interactively](https://code.claude.com/docs/en/headless), for the mode the agent ran in.
