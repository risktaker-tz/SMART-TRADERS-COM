const UNSELECTED_STARTER_FIELDS = new Set([
    'MARKET_LIST', 'SUBMARKET_LIST', 'SYMBOL_LIST', 'TRADETYPECAT_LIST',
    'TRADETYPE_LIST', 'TYPE_LIST', 'DURATIONTYPE_LIST', 'PURCHASE_LIST', 'AMOUNT_LIMITS',
]);

const verifyMutation = (source, restored) => {
    for (const attribute of Array.from(source.attributes)) {
        // XMLSerializer may materialize an inherited namespace declaration;
        // Blockly's fresh mutation DOM carries it implicitly, not as a field.
        if (attribute.namespaceURI === 'http://www.w3.org/2000/xmlns/' || attribute.name === 'xmlns') continue;
        if (restored?.getAttribute(attribute.name) !== attribute.value) {
            throw new Error('A saved block mutation could not be restored: ' + attribute.name);
        }
    }
    const children = Array.from(source.children);
    if (children.length) {
        const outputs = Array.from(restored?.children ?? []);
        if (children.length !== outputs.length) throw new Error('A saved block mutation child could not be restored.');
        children.forEach((child, index) => {
            const output = outputs[index];
            if (child.localName !== output.localName || child.textContent !== output.textContent) {
                throw new Error('A saved block mutation child could not be restored.');
            }
            verifyMutation(child, output);
        });
    }
};

export const verifyRestoredFields = (xml, workspace) => {
    // Inactive shadows exist in Blockly's serialized graph even though they are
    // not active workspace blocks. Verify both through the supported XML API.
    const restoredXml = window.Blockly.Xml.workspaceToDom(workspace);
    const variables = Array.from(xml.children).find(node => node.localName === 'variables');
    const restoredVariables = Array.from(restoredXml.children).find(node => node.localName === 'variables');
    for (const variable of Array.from(variables?.children ?? [])) {
        const id = variable.getAttribute('id');
        const restored = Array.from(restoredVariables?.children ?? []).find(node => id
            ? node.getAttribute('id') === id
            : node.textContent === variable.textContent && (node.getAttribute('type') ?? '') === (variable.getAttribute('type') ?? ''));
        if (!restored || restored.textContent !== variable.textContent ||
            (restored.getAttribute('type') ?? '') !== (variable.getAttribute('type') ?? '')) {
            throw new Error('A saved variable could not be restored.');
        }
    }
    const restoredNodes = Array.from(restoredXml.querySelectorAll('block, shadow'));
    const used = new Set();
    const pairs = new Map();
    for (const source of Array.from(xml.querySelectorAll('block, shadow'))) {
        const id = source.getAttribute('id');
        const type = source.getAttribute('type');
        const restored = restoredNodes.find(candidate => !used.has(candidate) &&
            candidate.getAttribute('type') === type && (!id || candidate.getAttribute('id') === id));
        if (!restored) throw new Error('A saved strategy block could not be restored: ' + type);
        if (source.localName !== restored.localName) {
            throw new Error('A saved block or shadow changed its kind: ' + type);
        }
        used.add(restored);
        pairs.set(source, restored);
        const block = workspace.getBlockById(restored.getAttribute('id'));
        if (block && typeof block.isShadow === 'function' && block.isShadow() !== (source.localName === 'shadow')) {
            throw new Error('A saved block or shadow changed its kind: ' + type);
        }
        for (const field of Array.from(source.children).filter(child => child.nodeName.toLowerCase() === 'field')) {
            const name = field.getAttribute('name');
            const fieldId = field.getAttribute('id');
            const value = fieldId || field.textContent;
            if (value === '' && UNSELECTED_STARTER_FIELDS.has(name)) continue;
            const output = Array.from(restored.children).find(child =>
                child.nodeName.toLowerCase() === 'field' && child.getAttribute('name') === name);
            const liveField = block?.getField(name);
            const label = liveField?.SERIALIZABLE === false;
            // Older XML identifies variables by name. Blockly adds an ID during
            // hydration; compare that ID only when the source actually specified it.
            const actual = output ? fieldId ? output.getAttribute('id') : output.textContent : label ? String(liveField.getValue()) : null;
            const numeric = typeof liveField?.getValue() === 'number';
            const matches = numeric
                ? value.trim() !== '' && Number(value) === Number(actual)
                : value === actual;
            if ((!output && !label) || !matches) {
                throw new Error('A saved setting could not be restored: ' + type + '.' + name);
            }
        }
    }
    for (const [source, restored] of pairs) {
        const sourceSlot = source.parentElement;
        const restoredSlot = restored.parentElement;
        const sourceParent = pairs.get(sourceSlot?.parentElement);
        if (sourceParent && (restoredSlot?.parentElement !== sourceParent ||
            restoredSlot.nodeName !== sourceSlot.nodeName ||
            restoredSlot.getAttribute('name') !== sourceSlot.getAttribute('name'))) {
            throw new Error('A saved strategy connection could not be restored.');
        }
        if (sourceSlot?.nodeName === 'xml' && restoredSlot?.nodeName !== 'xml') {
            throw new Error('A saved top-level block could not be restored.');
        }
        const mutation = Array.from(source.children).find(child => child.nodeName.toLowerCase() === 'mutation');
        const restoredMutation = Array.from(restored.children).find(child => child.nodeName.toLowerCase() === 'mutation');
        if (mutation) verifyMutation(mutation, restoredMutation);
        for (const axis of ['x', 'y']) {
            if (!source.hasAttribute(axis)) continue;
            const coordinate = Number(source.getAttribute(axis));
            if (!Number.isFinite(coordinate) || !restored.hasAttribute(axis) ||
                coordinate !== Number(restored.getAttribute(axis))) {
                throw new Error('A saved block position could not be restored: ' + axis);
            }
        }
        const data = Array.from(source.children).find(child => child.localName === 'data');
        if (data && !Array.from(restored.children).some(child => child.localName === 'data' && child.textContent === data.textContent)) {
            throw new Error('Saved block data could not be restored.');
        }
        for (const name of ['disabled', 'collapsed', 'movable', 'deletable']) {
            if (!source.hasAttribute(name)) continue;
            const expected = source.getAttribute(name);
            const actual = restored.getAttribute(name);
            const defaultValue = ['movable', 'deletable'].includes(name) ? 'true' : 'false';
            if (expected !== (actual ?? defaultValue)) throw new Error('A saved block state could not be restored: ' + name);
        }
        const comment = Array.from(source.children).find(child => child.nodeName.toLowerCase() === 'comment');
        if (comment && !Array.from(restored.children).some(child =>
            child.nodeName.toLowerCase() === 'comment' && child.textContent === comment.textContent)) {
            throw new Error('A saved block comment could not be restored.');
        }
    }
};
