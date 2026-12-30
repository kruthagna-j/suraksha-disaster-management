/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: '#3978D5',
          secondary: '#5AB7A5',
          bg: '#F5F8FC',
          card: '#FFFFFF',
          text: '#243247',
          warning: '#F4A340',
          danger: '#E46B6B',
          success: '#4CAF88',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 2px 12px -2px rgba(36, 50, 71, 0.06), 0 1px 4px -1px rgba(36, 50, 71, 0.04)',
      },
    },
  },
  plugins: [],
}
