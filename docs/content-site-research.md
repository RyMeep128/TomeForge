# Checking missing content on D&D Beyond and Roll20

Run `npm run research:sites -- druid-with-sourcebooks`. The script refreshes the local coverage audit, then checks each missing spell or creature on both sites. It uses D&D Beyond's filtered spell/monster listings and Roll20's named 5e compendium routes. No credentials or new dependencies are required.

Reports are written to `output/research/druid-with-sourcebooks-sites.json` and `.md`. Discovery results are cached locally for seven days. Use `--refresh` to repeat checks or `--limit 3` for a short trial. Requests are sequential, separated by one second, with a 20-second timeout. A challenge or rate limit stops further requests to that site for the run. Failed checks can be retried on the next run.

- `candidate`: an exact listing name or compendium heading was found. Review sourcebook and edition; matching names can refer to different rules versions or reprints.
- `purchase-required`: Roll20 redirected the compendium request to a marketplace product. This does not confirm access to the entry text.
- `review`: no exact candidate could be parsed, or a redirect was unexpected. Check aliases, additional listing pages, or changed markup manually.
- `not-found`: the requested route returned 404/410; it does not prove the entry is absent everywhere on the site.
- `blocked` or `error`: access challenge, rate limit, timeout, or HTTP failure. This is not evidence that content is missing.

The reports store only names, source labels, URLs, timestamps, and check outcomes. They do not download stat blocks or spell descriptions into the library, change expected manifests, establish Wild Shape eligibility, or mark an entry as covered. Use the links to verify the specific 2014-compatible publication and obtain content through your authorized sourcebook workflow. Pages requiring a login or purchase are left for manual review.
