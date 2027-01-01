"""Your experiment. Change the return line, save, and run lesson.py again."""


def rank(days):
    """Give one hotspot a score. Higher scores win a grant.

    days is a list of 14 traffic readings in bytes, oldest first.
    Try a total for the latest three days, then a rule of your own.
    """
    return days[-1]
