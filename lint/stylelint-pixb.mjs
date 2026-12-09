// Hover and press effects never zoom in. A press-in below 1 is the shared tactile pattern.
import stylelint from 'stylelint';

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = 'pixb/no-hover-scale';
export const messages = ruleMessages(ruleName, {
  rejected: 'Hover and press effects never zoom in: lift with translate, press in below 1.',
});

const interactiveState = /:(hover|active)\b/;
const scaleFunction = /\bscale(?:3d|x|y|z)?\(([^)]*)\)/gi;

function growsAboveOne(factors) {
  return (factors.match(/-?\d*\.?\d+%?/g) ?? []).some((factor) =>
    factor.endsWith('%') ? parseFloat(factor) > 100 : parseFloat(factor) > 1,
  );
}

function zooms(prop, value) {
  if (prop === 'scale') return growsAboveOne(value);
  if (prop !== 'transform') return false;
  return [...value.matchAll(scaleFunction)].some(([, factors]) => growsAboveOne(factors));
}

const rule = (primary) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;
  root.walkDecls((decl) => {
    const parent = decl.parent;
    if (parent?.type !== 'rule' || !interactiveState.test(parent.selector)) return;
    if (!zooms(decl.prop.toLowerCase(), decl.value)) return;
    report({ result, ruleName, message: messages.rejected, node: decl, word: decl.value });
  });
};
rule.ruleName = ruleName;
rule.messages = messages;

export default createPlugin(ruleName, rule);
