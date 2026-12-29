# Puzzle Board

A cork wall for solving any puzzle: parchment notes, photos, maps, push pins and wool.
It runs at <https://vj-madhu-dath.github.io/puzzle-board/>.

![An example wall about a missing violin](assets/example.jpg)

- Notes are clues, ideas, questions or tests. Wool can support, contradict or relate them.
- **What next?** lists what to check, worked out from your cards by plain rules.
- The same board can be read as a wall, a list, or a grid of clues against ideas.

## Your data

Boards and pictures stay in your browser (IndexedDB). There is no account, server or
analytics, and the page's security policy stops its scripts making network requests. Clearing the
browser's site data deletes your boards, so save a backup file now and then. A backup
holds one board with its pictures and can be opened in another browser.

## Run locally

Open `app/index.html` for the board, or `index.html` for the site around it. There is no build step and there are no dependencies.
A local copy and the website keep separate boards.

## Tests

```bash
node --test tests/logic.test.js
```
