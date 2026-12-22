# Kratos example downloads

<script setup>
import { withBase } from 'vitepress'
import { data as cases } from './kratos-upstream.data.mjs'
</script>

These cases come from [Kratos Multiphysics Examples](https://github.com/KratosMultiphysics/Examples).
Open an MDPA file in KKSS to inspect the mesh. To run a case, keep the files under
`source/` together in their original folders and follow the linked instructions.
Where supplied, the CAD files in `geometry/` approximate the mesh outline. For cases with saved simulation results, see [Worked Kratos cases](/guide/tutorial-kratos-examples).

<section v-for="item in cases" :key="item.id">
  <h2 :id="item.id">{{ item.title }}</h2>
  <p>{{ item.area }} · <a :href="item.source">Original instructions and files</a></p>
  <details>
    <summary>Download individual files ({{ item.files.length }})</summary>
    <ul>
      <li v-for="file in item.files" :key="file">
        <a :href="withBase('/examples/kratos-upstream/' + item.id + '/' + file)" download>{{ file }}</a>
      </li>
    </ul>
  </details>
</section>

<a :href="withBase('/examples/kratos-upstream/LICENSE')" download>Download the upstream license</a>
