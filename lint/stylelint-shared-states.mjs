// Hover, focus and press feedback lives in one place: the shared rule in styles/interactions.css.
// Elsewhere a state selector may reveal or move things, but never paint its own indicator.
import stylelint from 'stylelint';

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = 'pixb/shared-interaction-states';
export const messages = ruleMessages(ruleName, {
  rejected:
    'Hover, focus and press feedback comes from the shared rule in styles/interactions.css.',
});

const stateSelector = /:(?:hover|active|focus(?:-visible|-within)?)\b|\[data-highlighted\]/;
const pressSelector = /:active\b/;
// Browser scrollbars style their own thumb states.
const scrollbarPart = /::-webkit-scrollbar/;
const indicator =
  /^(?:outline(?:-\w+)?|border(?:-\w+)*|box-shadow|background(?:-color)?|color|text-decoration(?:-\w+)?)$/;

function pressesIn(prop, value) {
  return prop === 'scale' || (prop === 'transform' && /\bscale/i.test(value));
}

const rule = (primary) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;
  root.walkDecls((decl) => {
    const parent = decl.parent;
    if (parent?.type !== 'rule' || scrollbarPart.test(parent.selector)) return;
    if (!stateSelector.test(parent.selector)) return;
    const prop = decl.prop.toLowerCase();
    const press = pressSelector.test(parent.selector) && pressesIn(prop, decl.value);
    if (!indicator.test(prop) && !press) return;
    report({ result, ruleName, message: messages.rejected, node: decl, word: decl.prop });
  });
};
rule.ruleName = ruleName;
rule.messages = messages;

export default createPlugin(ruleName, rule);
