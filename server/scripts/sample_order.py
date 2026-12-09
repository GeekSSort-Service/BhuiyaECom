"""Places one made-up cash order on a development server, the way the website would: so that there is something on the
order desk before the website is connected. Uses the first published product."""
import json
import sys
import urllib.error
import urllib.request

base, key = sys.argv[1], sys.argv[2]


def call(method, path, body=None):
    request = urllib.request.Request(base + path, method=method,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"content-type": "application/json", "x-publishable-api-key": key})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        sys.exit(f"The server refused: {json.load(error).get('message')}")
    except urllib.error.URLError:
        sys.exit(f"No server at {base}. Start it first: sh scripts/dev.sh")


products = call("GET", "/store/products?limit=1")["products"]
if not products:
    sys.exit("There is no published product yet. Add one on the admin screens first.")
variant = products[0]["variants"][0]["id"]
cart = call("POST", "/store/carts", {"region_id": "reg_bd", "items": [{"variant_id": variant, "quantity": 1}]})["cart"]["id"]
call("POST", f"/store/carts/{cart}", {
    "shipping_address": {"first_name": "Sample", "last_name": "Buyer", "phone": "01700000000",
                         "address_1": "House 1, Road 1", "city": "Dhaka City"},
    "metadata": {"kc_note": "A sample order"}})
call("POST", f"/store/carts/{cart}/shipping-methods", {"option_id": "so_inside_dhaka"})
order = call("POST", f"/store/carts/{cart}/complete")["order"]
print(f"Sample order #{order['display_id']} placed: 1 x {products[0]['title']}, total {order['total']} taka.")
