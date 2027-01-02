import { defineConfig } from 'vitepress'

const repo = 'https://github.com/loumalouomega/KKSS'

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: 'KKSS',
  description:
    'Keep Kratos Simple Stupid — a cross-platform desktop application for pre- and post-processing Kratos Multiphysics simulations, built on the CAD-Preview and VSCode-MDPA-Preview extensions.',
  lang: 'en-US',

  // Deployed as a GitHub *project page* at
  // https://loumalouomega.github.io/KKSS/
  base: '/KKSS/',
  cleanUrls: true,
  lastUpdated: true,

  // Preserve upstream READMEs as static downloads. Their Markdown may contain non-Vue HTML.
  srcExclude: ['public/examples/kratos-upstream/**'],

  // localhost URLs (e.g. the Docker/noVNC quickstart) are runtime endpoints,
  // not site pages — don't fail the build on them.
  ignoreDeadLinks: [/^https?:\/\/localhost/, /^\/examples\/kratos\/.*\.(?:mdpa|py|vtk)$/, /^\/examples\/fit-cad\//, /^\/examples\/openscad\//],

  themeConfig: {
    nav: [
      { text: 'Download', link: '/download' },
      { text: 'Getting Started', link: '/guide/getting-started' },
      {
        text: 'Guide',
        items: [
          { text: 'Pre-Processing (CAD) Mode', link: '/guide/cad-mode' },
          { text: 'Post-Processing (Mesh) Mode', link: '/guide/mesh-mode' },
          { text: 'Kratos Problemtypes', link: '/guide/problemtypes' },
          { text: 'Which Problemtype for Which Problem', link: '/guide/choosing-a-problemtype' },
          { text: 'Coming from GiD', link: '/guide/from-gid' },
          { text: 'Coming from ParaView', link: '/guide/from-paraview' },
          { text: 'Coming from Salome', link: '/guide/from-salome' },
          { text: 'Scientific Plots & FEM Analysis', link: '/guide/scientific-plots' },
          { text: 'Geometry to Results Tutorials', link: '/guide/tutorial-geometry-to-results' },
          { text: 'Reading a Kratos Result', link: '/guide/tutorial-reading-results' },
          { text: 'AI Simulation Walkthrough', link: '/guide/tutorial-ai-simulation' },
          { text: 'Worked Kratos Cases', link: '/guide/tutorial-kratos-examples' },
          { text: 'Kratos Example Downloads', link: '/guide/kratos-upstream' },
          { text: 'Mesh to CAD (Fit to CAD)', link: '/guide/tutorial-mesh-to-cad' },
          { text: 'OpenSCAD, with No Install', link: '/guide/tutorial-openscad' },
          { text: 'Assistant Extensions', link: '/guide/assistant-extensions' },
          { text: 'File Formats', link: '/guide/file-formats' },
          { text: 'Configuration', link: '/guide/configuration' },
          { text: 'Verification', link: '/guide/verification' },
          { text: 'Known Limitations', link: '/guide/known-limitations' },
          { text: 'Troubleshooting', link: '/guide/troubleshooting' },
          { text: 'Remote Sessions (SSH)', link: '/guide/remote-sessions' },
          { text: 'Web Deployment (Docker)', link: '/guide/web-deployment' }
        ]
      },
      { text: 'Development', link: '/guide/development' },
      { text: 'GitHub', link: repo }
    ],

    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Download', link: '/download' },
          { text: 'Getting Started', link: '/guide/getting-started' },
          { text: 'Project Hub and team setup', link: '/guide/project-hub' },
          { text: 'Code and research', link: '/guide/studio' },
          { text: 'Pre-Processing (CAD) Mode', link: '/guide/cad-mode' },
          { text: 'Post-Processing (Mesh) Mode', link: '/guide/mesh-mode' },
          { text: 'Mesh to CAD (Fit to CAD)', link: '/guide/tutorial-mesh-to-cad' },
          { text: 'OpenSCAD, with No Install', link: '/guide/tutorial-openscad' },
          { text: 'Kratos Problemtypes', link: '/guide/problemtypes' },
          { text: 'Which Problemtype for Which Problem', link: '/guide/choosing-a-problemtype' },
          { text: 'Coming from GiD', link: '/guide/from-gid' },
          { text: 'Coming from ParaView', link: '/guide/from-paraview' },
          { text: 'Coming from Salome', link: '/guide/from-salome' },
          { text: 'Scientific Plots & FEM Analysis', link: '/guide/scientific-plots' },
          {
            text: 'Geometry to Results',
            collapsed: false,
            items: [
              { text: 'Overview', link: '/guide/tutorial-geometry-to-results' },
              { text: 'Reading a Kratos Result', link: '/guide/tutorial-reading-results' },
              { text: 'Structural Cantilever', link: '/guide/tutorial-structural' },
              { text: 'Cantilever Eigenmodes', link: '/guide/tutorial-eigen' },
              { text: 'Fluid Channel', link: '/guide/tutorial-fluid' },
              { text: 'Circular Pipe Flow', link: '/guide/tutorial-pipe-flow' },
              { text: 'Pipe Tee on Hexahedra', link: '/guide/tutorial-pipe-tee' },
              { text: 'Turbulent Obstacle Flow', link: '/guide/tutorial-rans' },
              { text: 'Conduction', link: '/guide/tutorial-thermal' },
              { text: 'Convective End', link: '/guide/tutorial-thermal-convective' },
              { text: 'Transient Wall Cooling', link: '/guide/tutorial-wall-cooling' },
              { text: 'Heat Generation', link: '/guide/tutorial-thermal-generation' },
              { text: 'NAFEMS Heat Benchmarks', link: '/guide/tutorial-nafems' },
              { text: 'NAFEMS Stress Benchmarks', link: '/guide/tutorial-nafems-stress' },
              { text: 'Cook’s Membrane', link: '/guide/tutorial-cooks-membrane' },
              { text: 'Spinning Disc Benchmark', link: '/guide/tutorial-rotating-disc' },
              { text: 'Large-Bend Cantilever', link: '/guide/tutorial-large-bend' },
              { text: 'Clamped Square Plate', link: '/guide/tutorial-clamped-plate' },
              { text: 'Pressurised Pipe', link: '/guide/tutorial-pressurised-pipe' },
              { text: 'Twisted Elliptical Bar', link: '/guide/tutorial-elliptical-bar' },
              { text: 'Buckling Column', link: '/guide/tutorial-buckling-column' },
              { text: 'Vibrating Bar Under Load', link: '/guide/tutorial-loaded-bar' },
              { text: 'Two Charged Spheres', link: '/guide/tutorial-two-spheres' },
              { text: 'Heated Wire', link: '/guide/tutorial-heated-wire' },
              { text: 'MBB Beam', link: '/guide/tutorial-mbb-beam' },
              { text: 'Stepped Shaft', link: '/guide/tutorial-stepped-shaft' },
              { text: 'Ball on a Plate', link: '/guide/tutorial-ball-on-plate' },
              { text: 'Plate with a Hole', link: '/guide/tutorial-plate-hole' },
              { text: 'Adaptive Refinement (L-Bracket)', link: '/guide/tutorial-adaptive-l' },
              { text: 'Shake-Table Sweep', link: '/guide/tutorial-shake-table' },
              { text: 'Natural Convection (Cavity)', link: '/guide/tutorial-buoyancy-cavity' },
              { text: 'Conjugate Heat Transfer (Channel)', link: '/guide/tutorial-conjugate-channel' },
              { text: 'Thermal Stress: Clamped Bar', link: '/guide/tutorial-thermal-stress-clamped' },
              { text: 'Thermal Stress: Free Expansion', link: '/guide/tutorial-thermal-stress-free' },
              { text: 'Bimetal Strip', link: '/guide/tutorial-thermal-stress-bimetal' },
              { text: 'Potential Flow', link: '/guide/tutorial-potential-flow' },
              { text: 'Shallow Water', link: '/guide/tutorial-shallow-water' },
              { text: 'FSI Coupling', link: '/guide/tutorial-fsi' },
              { text: 'FSI Interface Balance', link: '/guide/tutorial-interface-balance' },
              { text: 'CoSimulation Coupling', link: '/guide/tutorial-cosimulation' },
              { text: 'Virtual Wind Tunnel', link: '/guide/tutorial-wind-tunnel' },
              { text: 'Two-Fluid Dam Break', link: '/guide/tutorial-two-fluids' },
            ],
          },
          { text: 'AI Simulation Walkthrough', link: '/guide/tutorial-ai-simulation' },
          { text: 'Worked Kratos Cases', link: '/guide/tutorial-kratos-examples' },
          { text: 'Kratos Example Downloads', link: '/guide/kratos-upstream' },
          { text: 'Assistant Extensions', link: '/guide/assistant-extensions' },
          { text: 'File Formats', link: '/guide/file-formats' },
          { text: 'Configuration', link: '/guide/configuration' },
          { text: 'Verification', link: '/guide/verification' },
          { text: 'Known Limitations', link: '/guide/known-limitations' },
          { text: 'Troubleshooting', link: '/guide/troubleshooting' },
          { text: 'Remote Sessions (SSH)', link: '/guide/remote-sessions' }
        ]
      },
      {
        text: 'Development',
        items: [
          { text: 'Architecture & Building', link: '/guide/development' },
          { text: 'Roadmap', link: '/roadmap' },
          { text: 'Web Deployment (Docker)', link: '/guide/web-deployment' }
        ]
      }
    ],

    socialLinks: [{ icon: 'github', link: repo }],

    footer: {
      message: 'Released under the AGPL-3.0-or-later License.',
      copyright: '© Vicente Mataix Ferrándiz'
    },

    search: { provider: 'local' }
  }
})
