// Which description to show: the admin's (the default) or the storefront's (?api=store).
const which = new URLSearchParams(window.location.search).get("api") === "store" ? "store" : "admin"
document.getElementById(which).setAttribute("aria-current", "page")
window.SwaggerUIBundle({
  url: which === "store" ? "docs/store.yaml" : "docs/admin.json",
  dom_id: "#swagger",
  deepLinking: true,
  docExpansion: "none",
  filter: true,
  defaultModelsExpandDepth: -1,
  // a sign-in typed into "Authorize" is forgotten when the page is closed
  persistAuthorization: false,
  // do not send the description to an outside checker
  validatorUrl: null,
})
