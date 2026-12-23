# BRAINFORGE lexicon – licence

**File:** `content/lexicon/lexicon.json`
**Licence:** original work, written for this project and owned by the project. No third-party word list, dictionary or dataset was copied or adapted.

**Source:** the lexicon was hand-written for BRAINFORGE in December 2026. It contains:
- about 140 category words in 19 categories;
- 25 pairs of opposite synonym groups;
- 10 relation lists (young, sound, home, group, part–whole, function, worker–tool, worker–place, measuring instrument, degree).

Single English words and common word associations (for example "a puppy is a young dog") are general language facts, not anyone's copyrighted expression. The selection and arrangement here are original.

**Cost:** ₹0. Nothing was downloaded or purchased.

**Use:** free for any use within this project. If the project is ever published, this file may be released under the same licence as the rest of the code.

## Curation rules (why the lists look the way they do)
The verbal solver can only see what is in this file. To keep each puzzle's answer the only defensible one in the real world, not just in the data:
- **One category per word.** Every word belongs to exactly one category, and ambiguous words are left out (for example *orange*, a fruit and a colour; *tomato*, a fruit or a vegetable; *kiwi*, a bird and a fruit; *cricket*, an insect and a sport). A unit test enforces this.
- **Unique relation targets.** A relation lists only pairs whose answer is unique to that word. Pairs where a distractor could also be true were removed: *howl* (dogs howl too), *hiss* (cats hiss too), *flock of sheep* (a herd of sheep is also correct), *colony* (bees form colonies too), *string → guitar* (violins have strings), *wheel → car* (bicycles have wheels).
- **Clearly different meanings.** Synonym groups were picked to have clearly different meanings from each other, except for their own opposite, so a distractor from another group is never also a synonym.
- **Known limit.** This is a curated list, not a full dictionary. Language is open-ended, so a rare reading of a word could still make a distractor arguable. Report any puzzle that seems to have two answers; the fix is to edit this file and rebuild the bank.
