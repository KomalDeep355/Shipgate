/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        alabaster: '#FAF9F6',
        hairline: '#EAE6DF',
        ink: '#2B2A28',
        mute: '#6F6A62',
        sage: { bg: '#E6F4EA', fg: '#137333' },
        coral: { bg: '#FCE8E6', fg: '#C5221F' },
        amber: { bg: '#FEF7E0', fg: '#B06000' },
        sky: { bg: '#E8F0FE', fg: '#1A56B0' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 4px 20px rgba(24, 24, 27, 0.04)',
        lift: '0 8px 28px rgba(24, 24, 27, 0.08)',
      },
      borderRadius: { card: '16px' },
    },
  },
  plugins: [],
};
