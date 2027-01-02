const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Sport Prediction paper Bet ID creation submits the current slip selections', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'sport-prediction', 'sport-prediction.js'),
        'utf8'
    );
    const createPaperId = source.slice(
        source.indexOf('async function copyBetReviewPaperId()'),
        source.indexOf('function copyTextToClipboard', source.indexOf('async function copyBetReviewPaperId()'))
    );

    assert.match(createPaperId, /var selections = getRequestedSelections\(\);/);
    assert.match(createPaperId, /selections: selections/);
    assert.match(source, /el\.betReviewPaper\.addEventListener\('click', function \(\) \{\s*submitReviewedBet\('paper'\);/);
});
