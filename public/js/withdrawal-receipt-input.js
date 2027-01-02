(function (global) {
    function attachWithdrawalReceiptInput(options) {
        const { input, fileInput, status, bank } = options || {};
        if (!input || !fileInput || !status) return;

        const parseText = () => {
            const text = input.value.trim();
            if (!text || !global.ReceiptParser) return;
            const parsed = global.ReceiptParser.parseSmsTextByBank(bank, text);
            if (parsed.fields.reference && parsed.confidence >= 0.6) {
                input.value = parsed.fields.receiptUrl || parsed.fields.reference;
                status.textContent = 'Transaction reference extracted. Review it, then select Check to Approve.';
            } else if (parsed.warning) {
                status.textContent = parsed.warning;
            }
        };

        input.addEventListener('paste', () => global.setTimeout(parseText, 0));
        input.addEventListener('blur', parseText);
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            status.textContent = 'Scanning receipt image…';
            try {
                const parsed = await global.ReceiptParser.scanReceiptImageByBank(bank, file);
                if (!parsed.fields.reference) {
                    status.textContent = parsed.warning || 'Could not extract a transaction reference. Enter it manually.';
                    return;
                }
                input.value = parsed.fields.receiptUrl || parsed.fields.reference;
                status.textContent = `Transaction reference extracted from image${parsed.lowConfidence ? ' with low confidence; review it carefully' : ''}.`;
            } catch (error) {
                status.textContent = error.message || 'Could not scan this receipt image.';
            } finally {
                fileInput.value = '';
            }
        });
    }

    global.attachWithdrawalReceiptInput = attachWithdrawalReceiptInput;
})(window);
