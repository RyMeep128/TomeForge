import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { ROOT, jsonFiles, readJson } from '../compiler/files.js';
import { validateContent } from '../compiler/model.js';
import { loadSourceReviews, applySourceReview } from '../compiler/review.js';

const reviews = await loadSourceReviews(ROOT, true);
let count = 0;
for (const dir of ['library/imported', 'library/custom', 'private/content']) {
  for (const file of await jsonFiles(path.join(ROOT, dir))) {
    const record = validateContent(await readJson(file), file);
    if (!reviews[record.id]) continue;
    const result = validateContent(applySourceReview(record, reviews), file);
    await writeFile(file, JSON.stringify(result, null, 2) + '\n');
    count++;
  }
}
console.log(`Applied ${count} hash-bound source reviews.`);
