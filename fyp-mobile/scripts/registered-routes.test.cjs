const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const app = path.resolve(__dirname, '../app');
const layout = path.join(app, '_layout.tsx');
const source = ts.createSourceFile(layout, fs.readFileSync(layout, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = [];
function visit(node) {
  if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === 'Stack.Screen') {
    const name = node.attributes.properties.find(attribute =>
      ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'name');
    assert.ok(name?.initializer && ts.isStringLiteral(name.initializer), 'Stack.Screen requires a literal route name');
    names.push(name.initializer.text);
  }
  ts.forEachChild(node, visit);
}
visit(source);

test('all explicitly registered Stack screens correspond to actual route files', () => {
  assert.ok(names.length > 0);
  for (const name of names) {
    assert.ok(['.tsx', '.ts', '.jsx', '.js'].some(ext => fs.existsSync(path.join(app, name + ext)) ||
      fs.existsSync(path.join(app, name, 'index' + ext))), 'Missing screen: ' + name);
  }
  assert.equal(new Set(names).size, names.length, 'Duplicate Stack registrations');
});

test('existing package, portfolio and Planner screens remain registered', () => {
  for (const name of ['vendorpackages', 'imagesuploaded', 'planner', 'login', 'dashboard', 'vendordashboard']) {
    assert.ok(names.includes(name), 'Missing existing screen: ' + name);
  }
  assert.ok(!names.includes('packages'));
  assert.ok(!names.includes('images'));
});
