# PulseLife Food Library — Data Sources, Licences & Dish Listing

## 1. Data Sources & Licences
- **USDA FoodData Central (SR Legacy & Foundation):** Public Domain (CC0 1.0), U.S. Department of Agriculture, Agricultural Research Service. Used for all core foods, regional pack foods, and base dish ingredients (`source = "usda_fdc"`).
- **USDA Branded Median (`source = "usda_branded_median"`):** Used where SR Legacy lacks a staple:
  - **Paneer, raw (`ind_paneer_raw`):** Median of USDA Branded FDC IDs `2429587`, `2597884` (`321 kcal, 25g P, 1.8g C, 25g F` per 100 g).
  - **Soya Chunks / TVP (`ind_soya_chunks_dry`):** Median of USDA Branded FDC IDs `2671857`, `2105791`, `2025904` (`348 kcal, 52.2g P, 32.5g C, 0.6g F` per 100 g). Soaked/boiled (`ind_soya_chunks_cooked`) uses 1:3 hydration.
- **IFCT 2017 (NIN / ICMR, India):** Not bundled because NIN/ICMR copyright terms do not grant an unambiguous CC0/open redistribution licence without explicit written permission.
- **Indian Fish Mappings (closest sourced USDA SR Legacy entries):**
  - Rohu / Katla -> `174185` (Carp, cooked)
  - Pomfret -> `173683` (Pompano, cooked)
  - Surmai / Kingfish -> `174236` (King Mackerel, cooked)
  - Bangda / Hilsa -> `175120` (Atlantic Mackerel, cooked)
  - Mathi -> `175139` (Sardine)
  - Basa / Tilapia -> `175177` (Tilapia, cooked)
- **Common Dishes (`source = "computed_from_usda_fdc"`, `is_estimate = 1`):** Computed deterministically from explicit ingredient weights and stated cooked yield (`cooked_yield_g`). Home-style servings use moderate oil/ghee (3-10 g); restaurant-style variants explicitly include higher butter/ghee/oil.

## 2. Complete Dish Listing (206 Distinct Dishes)

| Dish | Pack | Serving (g) | kcal / Serving | P / C / F (g) |
| :--- | :--- | :---: | :---: | :---: |
| Duck & Bok Choy Rice Plate | east_asian | 440 | 495 | 39p / 46c / 16f |
| Edamame & Soba Noodle Bowl | east_asian | 270 | 325 | 22p / 45c / 9f |
| Salmon & Scallion Rice Bowl | east_asian | 380 | 578 | 39p / 54c / 22f |
| Tofu & Broccoli Stir-Fry with Rice | east_asian | 440 | 375 | 21p / 59c / 7f |
| Beef, Plantain & Tomato Plate | latin_american | 340 | 536 | 43p / 56c / 17f |
| Black Bean & Rice Bowl | latin_american | 400 | 541 | 20p / 94c / 10f |
| Chicken Fajita Tortilla Wrap | latin_american | 300 | 472 | 51p / 38c / 12f |
| Greek Feta & Cucumber Salad | mediterranean | 330 | 266 | 9p / 12c / 21f |
| Grilled Lamb & Couscous | mediterranean | 400 | 446 | 47p / 40c / 10f |
| Sardines on Pita with Tomato | mediterranean | 255 | 422 | 34p / 39c / 14f |
| Dates, Walnuts & Yogurt Snack | middle_eastern | 215 | 390 | 10p / 48c / 21f |
| Hummus, Pita & Cucumber Plate | middle_eastern | 280 | 468 | 16p / 59c / 20f |
| Lamb & Bulgur Pilaf | middle_eastern | 320 | 392 | 45p / 31c / 10f |
| 2 Plain Dosas with Sambar | south_asian | 290 | 401 | 14p / 71c / 7f |
| 2 Plain Parathas with Curd (Dahi) | south_asian | 230 | 420 | 13p / 57c / 16f |
| 2 Roti with Veg Sabzi | south_asian | 220 | 299 | 8p / 50c / 8f |
| Aloo Baingan (1 Katori) | south_asian | 150 | 121 | 2p / 18c / 5f |
| Aloo Gobi & 2 Rotis | south_asian | 220 | 296 | 9p / 51c / 7f |
| Aloo Gobi (1 Katori) | south_asian | 150 | 132 | 3p / 17c / 6f |
| Aloo Matar (1 Katori) | south_asian | 150 | 155 | 4p / 24c / 5f |
| Aloo Palak (1 Katori) | south_asian | 150 | 112 | 4p / 14c / 5f |
| Aloo Paratha (1 Piece) | south_asian | 115 | 263 | 7p / 43c / 8f |
| Aloo Paratha with Curd (1 Paratha + 1 Katori Dahi) | south_asian | 235 | 337 | 11p / 49c / 12f |
| Baingan Bharta & 2 Rotis | south_asian | 220 | 264 | 7p / 45c / 7f |
| Baingan Bharta (1 Katori) | south_asian | 150 | 104 | 1p / 12c / 6f |
| Banana Almond Milkshake (1 Glass) | south_asian | 280 | 248 | 9p / 31c / 11f |
| Bengali Mustard Fish Curry (Rohu / Katla) | south_asian | 180 | 279 | 29p / 1c / 17f |
| Besan Chilla (2 Savory Chickpea Pancakes) | south_asian | 150 | 272 | 13p / 35c / 9f |
| Besan Kadhi (Home-Style) | south_asian | 160 | 163 | 7p / 15c / 8f |
| Bhindi Masala & 2 Rotis | south_asian | 210 | 265 | 8p / 42c / 8f |
| Bhindi Masala (1 Katori) | south_asian | 140 | 98 | 2p / 8c / 7f |
| Boiled Egg & Cucumber Pepper Salad (2 Eggs) | south_asian | 210 | 173 | 13p / 5c / 11f |
| Boiled Egg Whole Wheat Sandwich | south_asian | 175 | 299 | 19p / 30c / 11f |
| Boiled Eggs & Rice Bowl (2 Eggs) | south_asian | 280 | 384 | 17p / 52c / 11f |
| Brown Rice & Toor Dal Bowl | south_asian | 320 | 414 | 14p / 76c / 6f |
| Butter Chicken & 1 Naan | south_asian | 290 | 546 | 44p / 46c / 20f |
| Butter Chicken (Home-Style, 1 Serving) | south_asian | 200 | 299 | 37p / 3c / 15f |
| Butter Chicken (Restaurant-Style) | south_asian | 220 | 409 | 33p / 4c / 29f |
| Chana Dal Tadka (1 Katori) | south_asian | 150 | 233 | 11p / 33c / 7f |
| Chana Palak (1 Katori) | south_asian | 160 | 204 | 10p / 28c / 7f |
| Chicken Biryani (Home-Style, 1 Plate) | south_asian | 350 | 619 | 38p / 58c / 24f |
| Chicken Biryani (Restaurant-Style, 1 Plate) | south_asian | 380 | 756 | 41p / 65c / 35f |
| Chicken Curry (Restaurant-Style) | south_asian | 220 | 391 | 33p / 5c / 26f |
| Chicken Do Pyaza (1 Serving) | south_asian | 200 | 294 | 31p / 6c / 16f |
| Chicken Fried Rice (1 Plate) | south_asian | 310 | 545 | 42p / 55c / 16f |
| Chicken Keema & 2 Rotis | south_asian | 240 | 455 | 45p / 40c / 12f |
| Chicken Korma (Home-Style) | south_asian | 200 | 369 | 34p / 4c / 24f |
| Chicken Korma (Restaurant-Style) | south_asian | 220 | 508 | 38p / 6c / 37f |
| Chicken Tikka & 2 Rotis | south_asian | 230 | 444 | 47p / 37c / 11f |
| Chicken Tikka (Grilled, 1 Serving) | south_asian | 160 | 273 | 43p / 1c / 10f |
| Chicken Tikka Masala (Home-Style) | south_asian | 200 | 280 | 39p / 3c / 12f |
| Chicken, Dal & Rice Fitness Bowl | south_asian | 360 | 501 | 48p / 63c / 5f |
| Chickpea Chana Chaat (1 Bowl) | south_asian | 180 | 200 | 10p / 35c / 3f |
| Chole Bhature (1 Plate) | south_asian | 280 | 649 | 20p / 97c / 20f |
| Chole Chawal Bowl | south_asian | 340 | 522 | 18p / 92c / 9f |
| Chole Masala & 2 Rotis | south_asian | 230 | 431 | 18p / 72c / 9f |
| Chole Masala (Home-Style) | south_asian | 160 | 245 | 11p / 34c / 8f |
| Chole Masala (Restaurant-Style) | south_asian | 180 | 327 | 12p / 38c / 15f |
| Chole with 1 Tandoori Naan | south_asian | 250 | 535 | 20p / 85c / 14f |
| Chole with 2 Whole Wheat Puris | south_asian | 220 | 445 | 17p / 65c / 14f |
| Coastal Crab Masala (1 Serving) | south_asian | 175 | 183 | 23p / 4c / 8f |
| Comfort Toor Dal, Rice & Ghee | south_asian | 320 | 453 | 14p / 81c / 8f |
| Cooked Basmati / White Rice (1 Cup / Katori) | south_asian | 160 | 212 | 4p / 45c / 1f |
| Cooked White Rice (1 Plate) | south_asian | 250 | 333 | 6p / 70c / 3f |
| Cucumber Onion Raita (1 Katori) | south_asian | 150 | 76 | 4p / 7c / 4f |
| Curd Rice (Home-Style) | south_asian | 250 | 287 | 7p / 49c / 7f |
| Curd Rice Bowl | south_asian | 340 | 351 | 9p / 59c / 9f |
| Dal & Roti Plate | south_asian | 260 | 481 | 23p / 71c / 12f |
| Dal Chawal Bowl | south_asian | 320 | 447 | 14p / 84c / 6f |
| Dal Fry (Home-Style) | south_asian | 150 | 195 | 8p / 29c / 6f |
| Dal Fry (Restaurant-Style) | south_asian | 180 | 280 | 9p / 34c / 13f |
| Dal Makhani & 1 Naan | south_asian | 250 | 444 | 17p / 67c / 13f |
| Dal Makhani (Home-Style) | south_asian | 160 | 209 | 11p / 27c / 7f |
| Dal Makhani (Restaurant-Style) | south_asian | 180 | 313 | 12p / 30c / 17f |
| Dal Tadka (Home-Style) | south_asian | 150 | 190 | 8p / 30c / 5f |
| Dal Tadka (Restaurant-Style) | south_asian | 180 | 268 | 9p / 33c / 12f |
| Egg Bhurji & Roti | south_asian | 250 | 428 | 20p / 38c / 22f |
| Egg Bhurji (2 Eggs, Anda Bhurji) | south_asian | 150 | 203 | 13p / 4c / 15f |
| Egg Bhurji on 2 Whole Wheat Toasts | south_asian | 200 | 338 | 20p / 28c / 16f |
| Egg Biryani (1 Plate) | south_asian | 340 | 530 | 18p / 64c / 21f |
| Egg Curry (2 Eggs + Gravy) | south_asian | 200 | 274 | 13p / 6c / 22f |
| Egg Dosa (Anda Dosa, 1 Piece) | south_asian | 140 | 220 | 10p / 26c / 8f |
| Egg Kathi Roll | south_asian | 165 | 306 | 11p / 32c / 15f |
| Egg Paratha (Anda Paratha, 1 Piece) | south_asian | 115 | 269 | 12p / 33c / 11f |
| Egg Pulao (1 Plate) | south_asian | 310 | 480 | 18p / 58c / 18f |
| Egg Tadka Dal (1 Katori) | south_asian | 185 | 253 | 14p / 21c / 12f |
| Everyday Mini Thali (2 Roti + Dal + Sabzi) | south_asian | 340 | 448 | 18p / 80c / 7f |
| Fish Curry & Steamed Rice | south_asian | 330 | 459 | 30p / 50c / 14f |
| Gobi Paratha (1 Piece) | south_asian | 110 | 218 | 7p / 34c / 7f |
| Greek Yogurt, Almonds & Dates Bowl | south_asian | 210 | 258 | 21p / 28c / 8f |
| Green Peas & Paneer Pulao | south_asian | 290 | 492 | 20p / 57c / 20f |
| Grilled Chicken Breast & 2 Rotis | south_asian | 240 | 399 | 47p / 37c / 6f |
| Grilled Chicken Whole Wheat Sandwich | south_asian | 195 | 326 | 38p / 29c / 6f |
| Grilled Paneer Sandwich | south_asian | 170 | 381 | 22p / 30c / 20f |
| High-Protein Chicken Dal Khichdi | south_asian | 320 | 463 | 40p / 52c / 9f |
| High-Protein Soya Vegetable Fried Rice | south_asian | 280 | 384 | 20p / 60c / 7f |
| Home-Style Chicken Curry (1 Serving) | south_asian | 200 | 297 | 30p / 5c / 17f |
| Home-Style Chicken Pulao (1 Plate) | south_asian | 330 | 527 | 42p / 57c / 13f |
| Home-Style Fish Curry (1 Katori) | south_asian | 180 | 248 | 26p / 4c / 14f |
| Home-Style Mutton Curry (1 Serving) | south_asian | 200 | 260 | 35p / 4c / 11f |
| Idli with Sambar (2 Idlis + 1 Katori Sambar) | south_asian | 230 | 258 | 10p / 46c / 4f |
| Jeera Aloo (1 Katori) | south_asian | 150 | 165 | 2p / 28c / 5f |
| Jeera Rice (1 Cup) | south_asian | 165 | 250 | 4p / 45c / 5f |
| Kadai Chicken (Home-Style) | south_asian | 200 | 299 | 32p / 3c / 17f |
| Kadai Chicken (Restaurant-Style) | south_asian | 220 | 389 | 34p / 3c / 26f |
| Kadai Paneer & 1 Naan | south_asian | 260 | 586 | 28p / 49c / 32f |
| Kadai Paneer (Home-Style, 1 Katori) | south_asian | 170 | 325 | 21p / 5c / 26f |
| Kadai Paneer (Restaurant-Style) | south_asian | 195 | 430 | 23p / 5c / 37f |
| Kadhi Chawal Bowl | south_asian | 320 | 382 | 11p / 62c / 9f |
| Kala Chana Masala | south_asian | 150 | 233 | 11p / 33c / 7f |
| Kanda Poha (1 Plate) | south_asian | 180 | 288 | 5p / 54c / 6f |
| Kanda Poha + 2 Boiled Eggs | south_asian | 280 | 424 | 17p / 52c / 16f |
| Karela Sabzi (1 Katori) | south_asian | 130 | 97 | 4p / 9c / 6f |
| Khaman Dhokla Plate (4 Pieces) | south_asian | 160 | 257 | 12p / 30c / 10f |
| Lauki / Bottle Gourd Sabzi (1 Katori) | south_asian | 150 | 58 | 1p / 5c / 4f |
| Lobia / Black-Eyed Pea Curry | south_asian | 150 | 178 | 9p / 26c / 5f |
| Mango Lassi (1 Glass) | south_asian | 250 | 172 | 7p / 24c / 6f |
| Masala Dosa (1 Dosa with Potato Filling) | south_asian | 175 | 257 | 5p / 40c / 9f |
| Masala Fish Roast & 2 Rotis | south_asian | 225 | 441 | 36p / 37c / 16f |
| Masala Fish Roast (1 Serving) | south_asian | 150 | 272 | 30p / 2c / 15f |
| Masala Oats Bowl (Savory Indian Oats) | south_asian | 220 | 227 | 8p / 36c / 6f |
| Masala Omelette (2 Eggs) | south_asian | 140 | 200 | 13p / 3c / 15f |
| Masoor Dal (1 Katori) | south_asian | 150 | 184 | 12p / 28c / 4f |
| Matar Paneer (Home-Style, 1 Katori) | south_asian | 170 | 314 | 20p / 10c / 23f |
| Matar Paneer (Restaurant-Style) | south_asian | 190 | 429 | 23p / 10c / 34f |
| Methi / Spinach Whole Wheat Thepla (2 Pieces) | south_asian | 85 | 222 | 7p / 36c / 7f |
| Mixed Veg Curry (Restaurant-Style) | south_asian | 180 | 196 | 4p / 18c / 12f |
| Mixed Veg Sabzi (1 Katori) | south_asian | 150 | 136 | 4p / 17c / 6f |
| Moong Dal (1 Katori) | south_asian | 150 | 170 | 9p / 26c / 4f |
| Moong Dal Chilla (2 Pancakes) | south_asian | 150 | 243 | 13p / 36c / 6f |
| Moong Dal Khichdi (Home-Style) | south_asian | 260 | 341 | 10p / 59c / 7f |
| Moong Khichdi with Curd | south_asian | 340 | 370 | 13p / 59c / 9f |
| Moong Sprouts Chaat (1 Bowl) | south_asian | 185 | 112 | 6p / 11c / 6f |
| Mutton Biryani (1 Plate) | south_asian | 350 | 599 | 41p / 58c / 20f |
| Mutton Curry & 2 Rotis | south_asian | 250 | 420 | 40p / 38c / 11f |
| Mutton Curry (Restaurant-Style) | south_asian | 220 | 359 | 37p / 5c / 20f |
| Mutton Keema Matar | south_asian | 180 | 265 | 34p / 9c / 10f |
| Mutton Saagwala (1 Serving) | south_asian | 200 | 242 | 35p / 5c / 9f |
| Oats, Whole Milk & Banana Porridge | south_asian | 280 | 338 | 12p / 57c / 8f |
| Onion Tomato Uttapam (1 Piece) | south_asian | 135 | 170 | 4p / 30c / 4f |
| Palak / Saag Chicken (Home-Style, 1 Serving) | south_asian | 200 | 259 | 38p / 5c / 9f |
| Palak Dal (Spinach Lentils) | south_asian | 160 | 164 | 8p / 26c / 4f |
| Palak Paneer (Home-Style, 1 Katori) | south_asian | 170 | 312 | 21p / 6c / 24f |
| Palak Paneer (Restaurant-Style) | south_asian | 190 | 403 | 24p / 7c / 33f |
| Palak Tofu (1 Katori) | south_asian | 180 | 131 | 11p / 6c / 8f |
| Paneer & Soya High-Protein Bhurji | south_asian | 180 | 294 | 27p / 11c / 17f |
| Paneer & Spinach (Palak Paneer) | south_asian | 270 | 409 | 23p / 14c / 30f |
| Paneer Bhurji & 2 Rotis | south_asian | 220 | 513 | 28p / 40c / 28f |
| Paneer Bhurji (1 Katori) | south_asian | 150 | 366 | 24p / 6c / 29f |
| Paneer Biryani (1 Plate) | south_asian | 330 | 625 | 26p / 60c / 31f |
| Paneer Butter Masala (Home-Style, 1 Katori) | south_asian | 180 | 349 | 21p / 6c / 28f |
| Paneer Butter Masala (Restaurant-Style) | south_asian | 200 | 469 | 24p / 7c / 41f |
| Paneer Dosa (1 Piece) | south_asian | 155 | 311 | 16p / 27c / 16f |
| Paneer Kathi Roll | south_asian | 180 | 436 | 22p / 36c / 24f |
| Paneer Paratha (1 Piece) | south_asian | 110 | 319 | 15p / 33c / 16f |
| Paneer Paratha with Curd (1 Paratha + 1 Katori Dahi) | south_asian | 230 | 393 | 19p / 39c / 20f |
| Paneer Tikka (Grilled, 1 Serving) | south_asian | 160 | 386 | 26p / 4c / 31f |
| Pav Bhaji (1 Plate, 2 Pav + Bhaji) | south_asian | 270 | 416 | 11p / 68c / 11f |
| Plain Dosa (1 Piece) | south_asian | 85 | 163 | 5p / 28c / 3f |
| Pomfret Tawa Fry (1 Piece) | south_asian | 135 | 316 | 28p / 6c / 19f |
| Prawns Masala & 2 Rotis | south_asian | 235 | 346 | 33p / 37c / 8f |
| Prawns Masala & Rice | south_asian | 320 | 393 | 31p / 51c / 7f |
| Prawns Masala / Curry (1 Katori) | south_asian | 165 | 197 | 27p / 4c / 8f |
| Punjabi Samosa (1 Piece) | south_asian | 80 | 211 | 4p / 30c / 8f |
| Puri Bhaji (3 Puris + Aloo Sabzi) | south_asian | 210 | 449 | 8p / 60c / 20f |
| Rajma & 2 Rotis | south_asian | 230 | 360 | 19p / 68c / 2f |
| Rajma Chawal Bowl | south_asian | 330 | 465 | 17p / 85c / 6f |
| Rajma Masala (Home-Style) | south_asian | 160 | 209 | 11p / 30c / 6f |
| Rajma Masala (Restaurant-Style) | south_asian | 180 | 280 | 12p / 33c / 12f |
| Rava / Suji Upma (1 Bowl) | south_asian | 190 | 279 | 8p / 45c / 7f |
| Rava Upma + 2 Boiled Eggs | south_asian | 285 | 406 | 20p / 43c / 16f |
| Sambar (1 Katori) | south_asian | 150 | 147 | 7p / 23c / 3f |
| Shahi Paneer (Home-Style, 1 Katori) | south_asian | 175 | 356 | 22p / 5c / 29f |
| Shahi Paneer (Restaurant-Style) | south_asian | 200 | 464 | 24p / 6c / 40f |
| South Indian Lemon Rice | south_asian | 200 | 322 | 6p / 50c / 10f |
| South Indian Mini Meal (Rice + Sambar + Curd) | south_asian | 380 | 444 | 15p / 79c / 8f |
| Soya Chunks Curry (1 Katori) | south_asian | 160 | 187 | 20p / 15c / 5f |
| Soya Chunks Khichdi | south_asian | 310 | 392 | 24p / 60c / 6f |
| Soya Chunks Pulao (1 Plate) | south_asian | 300 | 425 | 20p / 66c / 8f |
| Soya Curry & 2 Rotis | south_asian | 230 | 348 | 26p / 49c / 6f |
| Soya Keema Matar (1 Katori) | south_asian | 160 | 194 | 20p / 17c / 5f |
| Spiced Chickpea & Peanut Trail Mix | south_asian | 100 | 211 | 10p / 24c / 10f |
| Spiced Chickpea Curry & Basmati Rice | south_asian | 400 | 564 | 20p / 100c / 10f |
| Steamed Idli (1 Piece) | south_asian | 40 | 59 | 2p / 12c / 0f |
| Surmai / Kingfish Masala Fry | south_asian | 145 | 226 | 33p / 1c / 9f |
| Tandoori Chicken & Cucumber Salad | south_asian | 240 | 225 | 40p / 4c / 5f |
| Tandoori Chicken (2 Pieces) | south_asian | 180 | 323 | 38p / 1c / 17f |
| Tandoori Soya Tikka (1 Plate) | south_asian | 170 | 195 | 22p / 15c / 5f |
| Tawa Fish Fry (1 Serving) | south_asian | 145 | 259 | 32p / 7c / 10f |
| Tawa Paneer & Rice Bowl | south_asian | 280 | 478 | 24p / 50c / 20f |
| Tawa Shrimp / Prawns Fry | south_asian | 140 | 189 | 29p / 2c / 7f |
| Tofu Bhurji (1 Katori) | south_asian | 170 | 143 | 11p / 7c / 9f |
| Tomato Rasam (1 Katori) | south_asian | 150 | 67 | 3p / 10c / 2f |
| Toor / Arhar Dal (1 Katori) | south_asian | 150 | 187 | 9p / 31c / 4f |
| Toor Dal, Rice & 2 Boiled Eggs | south_asian | 380 | 508 | 25p / 75c / 11f |
| Vegetable Biryani (1 Plate) | south_asian | 300 | 419 | 9p / 69c / 12f |
| Vegetable Daliya / Bulgur Khichdi | south_asian | 220 | 194 | 7p / 34c / 4f |
| Vegetable Pulao (1 Plate) | south_asian | 280 | 356 | 7p / 63c / 8f |
| Warm Sweet Vermicelli / Seviyan Kheer (1 Katori) | south_asian | 160 | 220 | 7p / 34c / 7f |
| Whole Wheat Roti / Phulka (1 Piece) | south_asian | 38 | 107 | 4p / 20c / 2f |
| Chicken & Rice Bowl | us_western | 410 | 510 | 53p / 57c / 6f |
| Greek Yogurt Berry Parfait | us_western | 245 | 221 | 21p / 18c / 8f |
| Oatmeal with Banana & Peanut Butter | us_western | 320 | 436 | 13p / 68c / 14f |
| Salmon, Sweet Potato & Asparagus | us_western | 400 | 484 | 40p / 35c / 20f |
| Scrambled Eggs & Whole Wheat Toast | us_western | 185 | 380 | 23p / 26c / 20f |
| Turkey & Cheese Sandwich | us_western | 220 | 464 | 45p / 32c / 17f |
