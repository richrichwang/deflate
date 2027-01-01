"""Feedback for the first exercise only. No future traffic or network access."""
import sys


def check():
    try:
        from my_strategy import rank
    except SyntaxError as err:
        print(f"Check line {err.lineno} in my_strategy.py. Python says {err.msg}.")
        print("Keep the return line four spaces inside the function. Save and rerun.")
        return 1
    except ImportError:
        print("Keep the function name rank in practice/my_strategy.py.")
        return 1

    # Each input has exactly 14 daily readings, just like a real hotspot.
    cases = [
        [0] * 9 + [2, 8, 3, 6, 1],
        [900] * 11 + [4, 0, 7],
        [99] * 11 + [0, 0, 0],
        [1] * 11 + [108098444, 114009692, 148209962],
    ]
    for days in cases:
        target = sum(days[-3:])
        try:
            result = rank(days.copy())
        except Exception as err:
            print(f"Your rule raised {type(err).__name__} with 14 inputs. {err}")
            print("Check the brackets and make sure you only use positions in the list.")
            return 1
        if result != target:
            print(f"Latest three readings {days[-3:]}. Expected {target}. Got {result!r}.")
            if isinstance(result, list):
                print("You have a list. Add its values to return a single number.")
            elif result is None:
                print("Use return to send the calculated score back to the caller.")
            elif result == days[-1]:
                print("That looks like the latest day alone. Try a slice starting at -3.")
            elif result == days[-3]:
                print("Index -3 gives one item. How could a colon keep all three?")
            else:
                print("Only the last three values should contribute. Include zeros.")
            print("Save my_strategy.py with Command+S and run the check again.")
            return 1
    print("4/4 passed. Your rule totals three days, including zero and large values.")
    print("Next, predict how that will affect your picks before you reveal scores.")
    return 0


if __name__ == "__main__":
    sys.exit(check())
