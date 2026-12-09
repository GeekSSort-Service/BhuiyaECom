// Every area of the shop language, by file name. A new file in this folder is added here; lang.test.ts fails if one is missing.
import type { Dict } from "../types"
import ads from "./ads"
import autosales from "./autosales"
import blog from "./blog"
import bundles from "./bundles"
import categories from "./categories"
import common from "./common"
import counter from "./counter"
import couriers from "./couriers"
import customers from "./customers"
import dashboard from "./dashboard"
import discounts from "./discounts"
import expenses from "./expenses"
import history from "./history"
import importArea from "./import"
import login from "./login"
import loyalty from "./loyalty"
import messages from "./messages"
import notbuilt from "./notbuilt"
import orders from "./orders"
import print from "./print"
import products from "./products"
import purchases from "./purchases"
import reminders from "./reminders"
import reports from "./reports"
import reviews from "./reviews"
import server from "./server"
import settings from "./settings"
import shell from "./shell"
import stock from "./stock"
import support from "./support"
import tax from "./tax"
import website from "./website"

export const AREAS: Record<string, Dict> = {
  ads,
  autosales,
  blog,
  bundles,
  categories,
  common,
  counter,
  couriers,
  customers,
  dashboard,
  discounts,
  expenses,
  history,
  import: importArea,
  login,
  loyalty,
  messages,
  notbuilt,
  orders,
  print,
  products,
  purchases,
  reminders,
  reports,
  reviews,
  server,
  settings,
  shell,
  stock,
  support,
  tax,
  website,
}
