# resolving-an-identifier

<!-- 561-group-standards:badges:start -->
[![Red Cup Engineering](https://img.shields.io/badge/561%20Group-Red%20Cup%20Engineering-c0392b)](https://github.com/red-cup-engineering) [![License: MIT](https://img.shields.io/badge/license-MIT-c0392b)](LICENSE) [![Indigenous data: CARE](https://img.shields.io/badge/Indigenous%20data-CARE-4b6f44)](https://github.com/red-cup-engineering/.github/blob/main/GOVERNANCE.md) [![Tips welcome](https://img.shields.io/badge/tips-welcome-d4a017)](https://github.com/561-group/.github/blob/main/TIPS.md)
<!-- 561-group-standards:badges:end -->

Use `@561-group/resolving-an-identifier` to find content files and read records.
The CLI accepts an identifier such as `emsenn/offices/editor` and an optional `--from` directory.
It searches the nearest package by default.
Use `--global --root DIR` to search a tree.
The task tools import the `/local` entry point, which refuses global lookups.

For records, pass the result of `dataDir(unit, kind)` to `readDataPool` or `findDataRecord`.
For example, requirements live in `data/records/requirements-records`.
The reader includes records in the older `data/records/requirements` directory and replays daily logs in date order.
Use `appendDataRecord` with the current directory for new records.
