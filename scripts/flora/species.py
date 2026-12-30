"""The kinds of plant there are."""

# In step with SPECIES in src/flora/species.ts
SPECIES = ["liveOak", "valleyOak", "sycamore", "cottonwood", "willow", "buckeye", "walnut", "cedar", "redwood",
           "garden", "pistache", "coyoteBrush", "muleFat", "tamarisk", "elder", "hedge", "cypress", "sheoak",
           "eucalyptus", "elm", "fanPalm", "weeds", "pole", "wire", "birch", "maple", "pine"]
KIND = {name: i for i, name in enumerate(SPECIES)}
# The names that people who identified them on foot gave them
KNOWN = {"Quercus agrifolia": "liveOak", "Quercus lobata": "valleyOak", "Platanus racemosa": "sycamore", "Platanus": "sycamore",
         "Populus fremontii": "cottonwood", "Juglans hindsii": "walnut", "Salix": "willow", "Salix laevigata": "willow",
         "Tamarix": "tamarisk", "Tamarix parviflora": "tamarisk", "Tamarix ramosissima": "tamarisk", "Sambucus cerulea": "elder",
         "Sambucus nigra": "elder", "Aesculus californica": "buckeye"}
# One bush has the shape of another, whatever they are
BUSHES = ("willow", "muleFat", "coyoteBrush", "elder")
# What has no trunk to speak of, and may be over asphalt
FLAT_ON = ("hedge", "weeds", "fanPalm")
