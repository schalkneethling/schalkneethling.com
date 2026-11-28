---
title: "Introducing jev-lint: An Experimental Semantic Code Linter"
pubDate: 2026-11-28
description: jev-lint is an experimental command line linter for HTML, JavaScript and TypeScript that reports where a comment, a name or a test title says something the code does not do. This post covers what it reports, how it works, and how often its findings are correct.
author: Schalk Neethling
tags: [ ai, tooling, open-source ]
standardSite:
  publish: true
  documentAtUri: at://did:plc:brimpw7k46xczmr4pqst45df/site.standard.document/3n3fpvhu7ac2e
---

The comment in this code says the items are sorted cheapest first. The last line sorts the most expensive item to the top.

```js
// Sort by price, cheapest first.
cart.items.push(item);
cart.items.sort((a, b) => b.price - a.price);
```

The code is valid, so a linter that checks syntax and known patterns has nothing to report. Finding the problem takes comparing what the comment means with what the code does. jev-lint is an experiment in making that comparison automatically.

Today I am making [jev-lint](https://github.com/schalkneethling/jev-lint) public as an early release of an experimental idea. The rules have been measured on open-source code and have not yet been run on many real projects, so each finding is a place to look that still needs your own check. It is a semantic code linter for HTML, JavaScript and TypeScript, run from the command line. Semantic here means that it compares what a comment, a name or a title means with what the code does, and reports the places where the two disagree: a comment that describes something the code below it does not do, a test whose assertions never check what its title says, a link whose text does not say where it goes. This post covers what it reports, how it works, and how often it is correct, which, before a second model checks the findings, is about one finding in three.

## Problems Pattern Matching Does Not Detect

ESLint reports that a variable is unused. It does not report that a function called `getCart` writes to the database, because nothing about that is wrong syntactically. The problem appears only when the name and the body are read and their meanings compared. Here is what jev-lint reports, with `--experimental`, on a small demo project that ships with the repository:

```text
examples/demo/src/cart.ts

  9:8      function listItems
    error  The documentation of "listItems" says something the function does not do:
           "Returns every item in the cart, including items that are out of stock."
           The function: return cart.items.filter((item) => item.inStock);

  34:3     // Sort by price, cheapest first.
    error  Comment "Sort by price, cheapest first." says something the code below
           it does not do.
           The code below it:
             cart.items.push(item);
             cart.items.sort((a, b) => b.price - a.price);

examples/demo/test/cart.test.ts

  8:3      it("sorts items by price"
    error  Test "sorts items by price" does not check what its title claims.
           It asserts: assert.equal(cart.items.length, 2)
```

Each finding shows the code that the comment, name or title was compared with, because the model behind it answers with a probability and cannot say what the code does instead. With `--verify`, a second model adds a sentence that does. The documentation says out-of-stock items are returned, and the function filters on `item.inStock`. The test is titled for sorting and its only assertion counts the items.

The HTML rules work the same way. A field labeled "Postal code" with `type="number"` is valid markup, and it rejects every postal code that contains a letter. Three "Read more" links with identical accessible names are not reported as violations by an automated accessibility check, and give a screen reader user no information about where each one goes. jev-lint has nine rules for HTML, which also run on the JSX in React source, and ten for JavaScript and TypeScript.

## How It Works

The linter is built on [Jev](https://docs.typesafe.ai/), a model from TypeSafe that does not generate text. It answers questions such as a yes-or-no or multiple-choice question about some input and returns a probability. Models of this kind are called decision models, and I describe what they answer, with example requests, in [DecisionMachines3000: Ask Several Decision Models the Same Question](https://schalkneethling.com/posts/decisionmachines3000/). That makes it usable the way a function is: code asks a narrow question, gets a number back, and decides what to do with it.

```text
file → parser → select     small candidates with source locations
              → questions  one narrow question per claim, sent to Jev
              → assess     answers + facts the parser holds → one probability
              → thresholds error / warn / review
              → report     findings with the words checked and the evidence
```

Everything a syntax tree can establish is decided by the parser, and two of the default rules never call the model at all. A test whose only assertion is `assert.ok(true)` cannot fail, and a syntax tree is enough to establish that. Jev is asked only what remains, such as whether a doc comment and a function body describe the same behavior. Answers are cached on disk, so a second run over unchanged code costs nothing.

Classifying 15,560 candidates across 1,527 files of open-source code cost about $0.55.

Jev is the default model, and jev-lint reaches it through an adapter. The engine calls one function with an input and a set of questions, and expects an answer to each question in a fixed form. Each model has an adapter that supplies that function, together with the model's exact version and its price. The rules never call a model's API themselves, so supporting another model means writing one adapter and adding it to a list.

The second adapter is for [Snap](https://docs.subq.ai/endpoints/decisions-api/), a decision model from SubQ, and `--provider snap` selects it. The rules write their questions in the format Jev's API takes. Snap's API accepts that format unchanged, so its adapter is about fifty lines; an adapter for a model with a different format would translate the questions and the answers. Answers are cached per model version, so one model's answers are never reused for another. Every threshold in jev-lint was set against Jev, so I treat Snap's results as a first comparison.

## How Often It Is Correct

A linter that is wrong most of the time gets switched off, so I measured how often this one is correct. The measurement used an independent panel: two model labelers, Claude Opus and Claude Fable, each read the whole file behind a finding without being shown the other's answer or what the linter had concluded, and said whether the claim was true and whether a reviewer would want it raised. In this post a finding is correct only when both labelers answered yes to both questions, so a finding that is true and not worth raising does not count.

On code that no rule had been tuned against, about one in three of Jev's findings was correct. Most of the others had the same cause. Jev is given a candidate's own words and never the rest of the file, and the fact that decides most of them sits elsewhere: an enclosing `describe` block, a sibling function, a framework convention.

So jev-lint has a second stage. With `--verify`, each finding is handed, along with the source around it, to a second reader that can open files. Only the findings that reader confirms are reported, each with a reason that names the code that decided it:

```text
  13:8     function getCart
    warn   Function "getCart" has a side effect its name does not suggest.
           The function:
             const cart = db.carts.get(id);
             cart.lastViewed = Date.now();
             db.carts.save(cart);
             return cart;
           confirmed  `getCart` sets `lastViewed` and calls `db.carts.save`, so it is
                      a real persisted write.
```

| Run                                        | Correct, according to the panel |
| :----------------------------------------- | :------------------------------ |
| Jev alone                                  | 56 of 159 correct (35%)         |
| With `--verify` (Sonnet)                   | 45 of 53 correct (85%)          |
| With `--verify-model haiku`, first run     | 50 of 61 correct (82%)          |
| With `--verify-model haiku`, second run    | 48 of 56 correct (86%)          |

The second reader removes some correct findings along with the incorrect ones. Of the 159 findings, the panel had marked 56 as correct. The Sonnet reader kept 45 of those 56 and removed the other 11.

The reader does not need to be a large model. Claude Haiku, run twice over the same findings, was correct as often as Sonnet and kept more of the 56 correct findings: 50 on the first run and 48 on the second. It also cost far less: between $0.05 and $0.13 for both sets of code, against about $2 for Sonnet. I had expected the smaller model to do worse. The likely reason is that each finding arrives with the source around it, so the reader has the context without making a tool call to fetch it.

> **Note**: These numbers have limits. The labelers are models, and the second reader is a model of the same family, so this measures agreement between models and has not been scored against human labels. One of the second reader's instructions was added after a first run on the same code. Two rules can report the same function or test, and in that first run the reader removed findings with the reason that another rule had already reported the same code. It kept 42 findings, 32 of them correct (76%). I added an instruction that a finding which repeats another is decided on its own merits, and the run with that instruction is the 85% above. Because I wrote the instruction after seeing results on this code, the 85% does not come from unseen data. And the samples are small: the Sonnet figure is one run over 969 files, and the two Haiku runs differ from each other by five kept findings, which is about as large as the difference between the two models.

I ran the same comparison with Snap as the first model, at the thresholds set for Jev, and had the two labelers label the findings only Snap reported. Snap reported about half as many findings as Jev, 94 against 180. A larger share of them was correct: 49%, against 36% of the 163 Jev findings labeled for this comparison. It also found fewer of the 71 findings that the panel marked as correct for either model: 46, against 59 for Jev. With Haiku as the second reader, Snap kept 46 of its 94 findings, and 41 of those were correct. Thresholds set for Snap would move those numbers, and I have not done that work.

The same measurement decided which rules run by default. Three of the ten JavaScript and TypeScript rules do. Two of them never call Jev, and the third, `doc-matches-function`, has 2 of its 5 findings correct on unseen code, which is too few findings to decide on. The other seven are opt-in, because the panel marked fewer than half of their errors and warnings as correct, and `--experimental` turns them on for anyone who wants more findings to review.

## Trying It

jev-lint needs Node 24, pnpm and a TypeSafe API key, or a SubQ key for Snap. It is not on npm yet, so clone the repository and run it against any project on disk:

```bash
pnpm install
pnpm lint path/to/project
pnpm lint path/to/project --experimental --verify
pnpm lint path/to/project --experimental --verify-model haiku
pnpm lint path/to/project --since origin/main --format github
```

The last command classifies only what changed since the branch left `main` and prints annotations for a GitHub Actions job, which is the mode I expect to be most useful: words become inaccurate when the code next to them changes. The repository reads the API key from 1Password through Varlock, and the README explains how to point that at a different item. `--verify` uses Sonnet as the second reader and `--verify-model haiku` uses Haiku. Both run Claude Code with read-only tools, so they need Claude Code installed and signed in.

| Option                    | What it does                                                                  |
| :------------------------ | :---------------------------------------------------------------------------- |
| `--verify`                | Reports only the findings a second reader confirms after reading the file.    |
| `--verify-model haiku`    | The same, with the smaller and cheaper reader.                                |
| `--provider snap`         | Asks SubQ's Snap in place of Jev.                                             |
| `--changed`, `--since`    | Classifies only what overlaps changed lines.                                  |
| `--baseline`              | Leaves out findings an existing project has already recorded.                 |
| `--format json`           | Gives a coding agent each finding with the words checked and the evidence.    |
| `--evidence`              | Shows Jev's answers and the parser's facts under each finding.                |

## What to Expect From a First Release

This is an early release of an experiment, and I would treat every finding as a place to look. Without `--verify`, most findings will not be worth acting on. With it, the list is short and mostly correct, and it will miss some real problems. CSS rules are catalogued and not built. Running it on more real projects is the reason for publishing now: I would like to know what it reports on yours.

The idea I would keep from the work so far is the division of labor. A small, cheap model that answers narrow questions is good at narrowing fifteen thousand candidates to a few hundred, and poor at the final decision, because that decision depends on context it was never shown. A reader with the whole file makes that decision well, and would be far too slow and costly to run on all fifteen thousand.

**How this work was done:** I built jev-lint with Claude Code. I set the direction and made the product decisions, including which rules to remove, which to make opt-in, and to build the second reader into the tool. Claude Code wrote most of the code, ran the independent labeling rounds, and drafted this post.

## Further Reading

- [The jev-lint repository](https://github.com/schalkneethling/jev-lint), where the README lists every rule and whether it runs by default.
- [The findings document](https://github.com/schalkneethling/jev-lint/blob/main/docs/findings.md), which records each experiment in order, including the ones that failed; sections 31 to 34 hold the measurements quoted here.
- [Confirming findings](https://github.com/schalkneethling/jev-lint/blob/main/docs/verify-findings.md), for how `--verify` works and how to hand the findings to a different coding agent.
- [DecisionMachines3000: Ask Several Decision Models the Same Question](https://schalkneethling.com/posts/decisionmachines3000/), my earlier post on what a decision model answers, and on a page for sending Jev, Snap and one other model the same question and comparing their answers.
- [The TypeSafe documentation](https://docs.typesafe.ai/), for Jev and the question types jev-lint asks.
