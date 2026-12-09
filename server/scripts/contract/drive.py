"""Walk the whole store API of a live server and write down every answer, for the contract check."""
import json
import subprocess
import sys
import urllib.error
import urllib.request

base, program, out = sys.argv[1], sys.argv[2], sys.argv[3]
KEY = "pk_contract"
answers = []


def call(method, path, body=None, headers=None, raw=None):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    h = {"content-type": "application/json", **(headers or {})}
    request = urllib.request.Request(base + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(request) as response:
            status, text = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, text = error.code, error.read()
    try:
        return status, json.loads(text) if text else None
    except ValueError:
        return status, text.decode(errors="replace")


def store(operation, method, path, body=None, headers=None, expect=200):
    status, answer = call(method, path, body, {"x-publishable-api-key": KEY, **(headers or {})})
    answers.append({"op": operation, "status": status, "body": answer, "expected": expect, "request": f"{method} {path}"})
    return answer


email = "contract@example.test"
added = subprocess.run([program, "staff-add", email, "owner", "Contract"], capture_output=True, text=True, check=True)
password = [l for l in added.stdout.splitlines() if "shown only" in l][0].split()[-1]
token = call("POST", "/admin/login", {"email": email, "password": password})[1]["token"]
admin = {"authorization": f"Bearer {token}"}

parent = call("POST", "/admin/categories", {"name": "Parent shelf"}, admin)[1]["category"]
child = call("POST", "/admin/categories", {"name": "Child shelf", "parent_id": parent["id"]}, admin)[1]["category"]
picture = call("POST", "/admin/uploads", headers=admin, raw=b"\xff\xd8\xff\xe0test")[1]["path"]
product = call("POST", "/admin/products", {
    "title": "Contract product", "handle": "contract-product", "status": "published", "subtitle": "Small",
    "description": "For the check.", "category_ids": [child["id"]], "images": [picture],
    "variants": [{"title": "A", "price_paisa": 19950, "compare_at_paisa": 25000, "stock": 20, "sku": "C-A"},
                 {"title": "B", "price_paisa": 30000}]}, admin)[1]["product"]
variant = "variant_" + product["variants"][0]["id"].replace("-", "")
prod = "prod_" + product["id"].replace("-", "")

store("listRegions", "GET", "/store/regions")
store("getRegion", "GET", "/store/regions/reg_bd")
store("getRegion", "GET", "/store/regions/reg_x", expect=404)
store("listProducts", "GET", "/store/products?region_id=reg_bd&limit=12")
store("listProducts", "GET", f"/store/products?id%5B0%5D={prod}")
store("listProducts", "GET", "/store/products?limit=0", expect=400)
store("listCategories", "GET", "/store/product-categories")
store("getDelivery", "GET", "/store/kc/delivery")
for operation, path in [
        ("listCollections", "/store/collections"), ("listProductTags", "/store/product-tags"),
        ("getShopDetails", "/store/kc/shop-details"), ("getDisplay", "/store/kc/display"),
        ("getProductPageSettings", "/store/kc/product-page"), ("listBanners", "/store/banners"),
        ("listPopups", "/store/popups"), ("listPopular", "/store/kc/popular"),
        ("listBoughtTogether", f"/store/kc/products/{prod}/together"), ("listBundles", "/store/bundles"),
        ("listReviews", f"/store/reviews?product_id={prod}"), ("reviewSummaries", "/store/reviews/summary"),
        ("listBlogPosts", "/store/blog-posts")]:
    store(operation, "GET", path)

cart = store("createCart", "POST", "/store/carts", {"region_id": "reg_bd"})["cart"]["id"]
store("getCart", "GET", f"/store/carts/{cart}")
store("getCart", "GET", "/store/carts/cart_x", expect=404)
filled = store("addLine", "POST", f"/store/carts/{cart}/line-items", {"variant_id": variant, "quantity": 2})
line = filled["cart"]["items"][0]["id"]
store("addLine", "POST", f"/store/carts/{cart}/line-items", {"variant_id": variant, "quantity": 99}, expect=400)
store("updateLine", "POST", f"/store/carts/{cart}/line-items/{line}", {"quantity": 3})
address = {"first_name": "Sample", "last_name": "Buyer", "phone": "01712345678", "address_1": "House 1",
           "address_2": "Area", "city": "Dhaka City", "province": "Dhaka", "postal_code": "", "country_code": "bd"}
store("updateCart", "POST", f"/store/carts/{cart}", {"email": "01712345678@phone.invalid", "shipping_address": address,
      "metadata": {"kc_note": "Ring first", "kc_sms_ok": True, "kc_source": "web", "kc_attr": {"utm_source": "x"}}})
store("updateCart", "POST", f"/store/carts/{cart}", {"promo_codes": ["NOPE"]}, expect=400)
store("listShippingOptions", "GET", f"/store/shipping-options?cart_id={cart}")
store("setShippingMethod", "POST", f"/store/carts/{cart}/shipping-methods", {"option_id": "so_inside_dhaka"})
store("listPaymentProviders", "GET", "/store/payment-providers?region_id=reg_bd")
collection = store("createPaymentCollection", "POST", "/store/payment-collections", {"cart_id": cart})
store("createPaymentSession", "POST", f"/store/payment-collections/{collection['payment_collection']['id']}/payment-sessions",
      {"provider_id": "pp_system_default"})
second = store("addLine", "POST", f"/store/carts/{cart}/line-items",
               {"variant_id": "variant_" + product["variants"][1]["id"].replace("-", ""), "quantity": 1})
store("deleteLine", "DELETE", f"/store/carts/{cart}/line-items/{second['cart']['items'][-1]['id']}")
done = store("completeCart", "POST", f"/store/carts/{cart}/complete")
store("completeCart", "POST", "/store/carts/cart_x/complete", expect=404)
store("addLine", "POST", f"/store/carts/{cart}/line-items", {"variant_id": variant, "quantity": 1}, expect=400)
store("getCart", "GET", f"/store/carts/{cart}")
order = done["order"]["id"]
store("getOrder", "GET", f"/store/orders/{order}", headers={"x-kc-order-cart": cart})
store("getOrder", "GET", f"/store/orders/{order}", expect=404)
status, refused = call("GET", "/store/regions")
answers.append({"op": "listRegions", "status": status, "body": refused, "expected": 400, "request": "GET without key"})

json.dump(answers, open(out, "w"))
print(f"{len(answers)} answers written")
