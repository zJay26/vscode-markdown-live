import { acceptCompletion, autocompletion, type CompletionContext, type Completion } from '@codemirror/autocomplete';
import { keymap } from '@codemirror/view';

const symbols = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'theta', 'lambda', 'mu', 'pi', 'sigma', 'phi', 'varphi', 'omega',
  'Gamma', 'Delta', 'Sigma', 'Omega', 'infty', 'int', 'iint', 'sum', 'prod', 'lim', 'ln', 'log', 'sin', 'cos', 'tan',
  'partial', 'nabla', 'cdot', 'times', 'div', 'pm', 'neq', 'geq', 'leq', 'approx', 'equiv', 'in', 'notin', 'subseteq',
  'forall', 'exists', 'rightarrow', 'Rightarrow', 'leftarrow', 'leftrightarrow', 'implies', 'dots', 'ldots',
];
const options: Completion[] = symbols.map(command => ({ label: '\\' + command }));
for (const command of ['sqrt', 'frac', 'mathbf', 'mathbb', 'mathrm', 'text', 'hat', 'vec', 'overline', 'underline']) {
  const label = '\\' + command;
  const args = command === 'frac' ? '{}{}' : '{}';
  options.push({
    label, detail: label + args,
    apply(view, _option, from, to) {
      view.dispatch({
        changes: { from, to, insert: label + args },
        selection: { anchor: from + label.length + 1 },
        userEvent: 'input.complete',
      });
    },
  });
}

function complete(context: CompletionContext) {
  const match = context.matchBefore(/\\[A-Za-z]*/);
  if (!match) return null;
  return { from: match.from, options, validFor: /^\\[A-Za-z]*$/ };
}

export const latexCompletion = [
  autocompletion({ override: [complete], icons: false, maxRenderedOptions: 10 }),
  keymap.of([{ key: 'Tab', run: acceptCompletion }]),
];
