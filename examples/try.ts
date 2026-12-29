// A fictional family to experiment with. Run it with: node examples/try.ts Asha Ravi
import { validateTree } from '../src/model/validate.ts';
import { findRelationships } from '../src/relationships/finder.ts';
import { TreeBuilder } from '../tests/builder.ts';

const { tree } = new TreeBuilder()
  .people('m:George f:Helen m:Tom f:Nina f:Priya m:Karl f:Asha m:Ravi f:Lena m:Omar')
  .parents('Tom', 'George Helen')
  .parents('Priya', 'George Helen')
  .parents('Asha', 'Tom Nina')
  .parents('Ravi', 'Priya Karl')
  .parents('Lena', 'Ravi')
  .couple('George', 'Helen')
  .couple('Tom', 'Nina')
  .couple('Priya', 'Karl')
  .couple('Asha', 'Omar');

for (const issue of validateTree(tree)) console.log(`${issue.severity}: ${issue.message}`);

const [from, to] = process.argv.slice(2);
const names = tree.people.map((person) => person.displayName);
if (!from || !to || !names.includes(from) || !names.includes(to)) {
  console.log(`Give two names from: ${names.join(', ')}`);
} else {
  const found = findRelationships(tree, from, to);
  if (found.length === 0) console.log(`${from} and ${to} are not connected.`);
  for (const { label, path } of found) {
    const route = [from, ...path.steps.map((step) => `${step.personId} (${step.link})`)].join(' > ');
    console.log(`${to} is ${from}'s ${label}\n  ${route}`);
  }
}
