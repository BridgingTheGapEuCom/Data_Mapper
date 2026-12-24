// The examples of the format draft, read from the repository when the application is built.
const files = import.meta.glob<string>('../../../mapping_rules_format/{bmdl-draft,complex_example}/**/*.{json,xml}', { query: '?raw', import: 'default', eager: true });

export const examples = Object.entries(files).map(([path, text]) => ({ path: path.replace('../../../mapping_rules_format/', ''), text }));
