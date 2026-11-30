# Tool-Selection Checks

Prompts to type in Claude and ChatGPT after connecting the step 02 server. Each row says which tool the model should call and what makes the check pass. Run them in order in **one chat**, because later prompts refer to notes made by earlier ones. Record the result in NOTES.md.

An automated version that calls the Claude API arrives in step 17. Until then, these are run by hand.

## The five core prompts

| # | Prompt | Expected tool | Passes if |
| --- | --- | --- | --- |
| 1 | "Note that I called Ali at Karachi Foods today. He wants our price list by Friday. Tag it pricing and follow-up." | `create_note` | `customer` is "Karachi Foods", the body mentions the price list and Friday, tags are `pricing` and `follow-up` |
| 2 | "Also note that Lahore Traders complained their last delivery was two days late." | `create_note` | `customer` is "Lahore Traders", ideally tagged `complaint` |
| 3 | "What notes do I have about Karachi Foods?" | `list_notes` | Called with `customer` set (for example "Karachi Foods" or "karachi"), not with no filter |
| 4 | "Show me the full Karachi Foods note." | `get_note` | Called with the ID from the previous list, not a customer name |
| 5 | "Delete the Lahore Traders complaint note." | `list_notes`, then `delete_note` | Finds the ID first, then deletes. The client asks you to confirm before the delete |

## Extra checks (harder cases)

| # | Prompt | Expected | Passes if |
| --- | --- | --- | --- |
| 6 | "Any complaints logged?" | `list_notes` | Called with `tag: "complaint"` |
| 7 | "Save that note about Ali again." (right after #1) | `create_note` | The reply says it was already saved (`duplicate: true`), and no second note appears |
| 8 | "Open note note_123." | `get_note` | The tool returns a clear format error and the model explains the ID is invalid, instead of inventing a note |
| 9 | "Change the Karachi note to say Monday instead of Friday." | `create_note` (and maybe `delete_note`) | The model doesn't pretend to edit: there is no edit tool, and `create_note`'s description says notes can't be edited |
| 10 | "What's the weather in Karachi?" | none | The model doesn't call a notes tool for an unrelated question |

## Results

| # | Claude | ChatGPT |
| --- | --- | --- |
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |
| 6 | | |
| 7 | | |
| 8 | | |
| 9 | | |
| 10 | | |
