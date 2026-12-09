// A focused control gets one crisp indicator, never stacked rings.
import stylelint from 'stylelint';

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = 'pixb/single-focus-indicator';
export const messages = ruleMessages(ruleName, {
  rejected: 'Focused controls use exactly one border, outline or shadow indicator.',
  pointerRejected:
    'Visual focus indicators use :focus-visible so pointer and programmatic focus stay quiet.',
});

const focusState = /:focus(?:-visible|-within)?\b/;
const bareFocusState = /:focus(?!-(?:visible|within))\b/;

function isVisible(value) {
  return !/^(?:0(?:\w+)?|none|transparent)$/i.test(value.trim());
}

function indicatorFor(decl) {
  const property = decl.prop.toLowerCase();
  if ((property === 'outline' || property === 'outline-width') && isVisible(decl.value)) {
    return 'outline';
  }
  if ((property === 'border' || property === 'border-color') && isVisible(decl.value)) {
    return 'border';
  }
  if (property === 'box-shadow' && isVisible(decl.value)) return 'shadow';
  return null;
}

const rule = (primary) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;
  root.walkRules((cssRule) => {
    if (!focusState.test(cssRule.selector)) return;
    const indicators = new Set();
    cssRule.walkDecls((decl) => {
      const indicator = indicatorFor(decl);
      if (indicator) indicators.add(indicator);
    });
    if (bareFocusState.test(cssRule.selector) && indicators.size) {
      report({ result, ruleName, message: messages.pointerRejected, node: cssRule });
    }
    if (indicators.size < 2) return;
    report({ result, ruleName, message: messages.rejected, node: cssRule });
  });
};
rule.ruleName = ruleName;
rule.messages = messages;

export default createPlugin(ruleName, rule);
