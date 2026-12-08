import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { id: "/terrain", name: "SANISPA Terrain", short_name: "Terrain", description: "Planning et interventions des techniciens SANISPA", start_url: "/terrain", scope: "/", display: "standalone", background_color: "#f2f4f5", theme_color: "#14201f", lang: "fr", icons: [{src:"/icons/icon.svg",sizes:"any",type:"image/svg+xml",purpose:"any"}], shortcuts: [{name:"Mon planning",url:"/terrain/planning"},{name:"Mes interventions",url:"/terrain/interventions"}] };
}
