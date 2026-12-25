import listed from '../../../mapping_rules_format/example-files.json' with { type: 'json' };

// The examples of the format draft, read from the repository when the application is built.
const files = import.meta.glob<string>('../../../mapping_rules_format/{bmdl-draft,complex_example}/**/*.{json,xml}', { query: '?raw', import: 'default', eager: true });

/** The tests build the application with only the examples of this project, whatever else is in the folders. */
const all = !import.meta.env.VITE_LISTED_EXAMPLES;
export const examples = Object.entries(files).map(([path, text]) => ({ path: path.replace('../../../mapping_rules_format/', ''), text })).filter(f => all || listed.includes(f.path));
