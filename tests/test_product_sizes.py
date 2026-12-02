"""Sizes of the same product sit together, smallest first, in every list."""

from app.services.product_names import size_parts, sort_key


def test_the_size_comes_out_of_the_name_whatever_way_it_is_written():
    assert size_parts('9" Classic Cheesecake') == ("classic cheesecake", 9.0)
    assert size_parts("Round Carrot Cake (8 inch)") == ("round carrot cake", 8.0)
    assert size_parts("10” Pareve Cheesecake") == ("pareve cheesecake", 10.0)  # an iPad's curly quote
    assert size_parts("Babka - Large") == ("babka", 3.0)
    assert size_parts("6 Pack Cookies") == ("cookies", 6.0)
    assert size_parts("Challah") == ("challah", 0.0)
    assert size_parts("Mousse Glasses (4 Flavors)")[1] == 0.0  # a count of flavours isn't a size


def test_sizes_sort_together_and_smallest_first():
    names = ['10" Classic Cheesecake', '8" Round Carrot Cake', 'Babka - Large', '9" Classic Cheesecake',
             'Babka - Small', 'Round Carrot Cake (10 inch)', 'Challah']
    assert sorted(names, key=sort_key) == [
        'Babka - Small', 'Babka - Large', 'Challah', '9" Classic Cheesecake', '10" Classic Cheesecake',
        '8" Round Carrot Cake', 'Round Carrot Cake (10 inch)',
    ]


def test_plain_numbers_in_a_name_sort_as_numbers():
    assert sorted(["Cake 10", "Cake 9", "Cake 2"], key=sort_key) == ["Cake 2", "Cake 9", "Cake 10"]


def _make(client, *names):
    for n in names:
        r = client.post("/api/v1/products", json={"name": n, "price": "10.00", "category": "Cakes"})
        assert r.status_code == 201, r.text


def test_the_order_screen_list_keeps_sizes_together(client):
    _make(client, '10" Classic Cheesecake', '8" Carrot Cake', '9" Classic Cheesecake', "Apple Pie")
    for url in ("/api/v1/products?active=true", "/api/v1/products?category=Cakes"):
        names = [p["name"] for p in client.get(url).json()]
        assert names == ["Apple Pie", '8" Carrot Cake', '9" Classic Cheesecake', '10" Classic Cheesecake'], url


def test_search_keeps_sizes_together_and_finds_by_the_name_without_its_size(client):
    _make(client, '10" Classic Cheesecake', '9" Classic Cheesecake', "Cheese Danish")
    names = [p["name"] for p in client.get("/api/v1/products/search?q=classic").json()]
    assert names == ['9" Classic Cheesecake', '10" Classic Cheesecake']
    names = [p["name"] for p in client.get("/api/v1/products/search?q=chee").json()]
    assert names[0] == "Cheese Danish" and names[1:] == ['9" Classic Cheesecake', '10" Classic Cheesecake']


def test_the_website_keeps_sizes_together(client):
    _make(client, '10" Classic Cheesecake', '9" Classic Cheesecake')
    for p in client.get("/api/v1/products").json():
        client.put(f"/api/v1/products/{p['id']}", json={"show_on_menu": True})
    names = [p["name"] for p in client.get("/api/v1/public/products").json()]
    assert names == ['9" Classic Cheesecake', '10" Classic Cheesecake']
