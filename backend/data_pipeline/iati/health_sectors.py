"""DAC purpose codes kept by the IATI pull.

Source: IATI Standard 2.03 DAC 5-digit sector codelist,
https://iatistandard.org/en/iati-standard/203/codelists/sector/

The set is the health chapter (121–123), the population and reproductive-health
chapter (130), and the social-mitigation-of-HIV code (16064). Vocabulary 2
code 120, "Health, total", is kept as well: some publishers report only that
three-digit category. Water, school feeding, food security, and general
humanitarian codes are not health sectors on this list.
"""

from __future__ import annotations

# Vocabulary 1, DAC 5-digit purpose codes.
HEALTH_SECTORS: dict[str, str] = {
    "12110": "Health policy and administrative management",
    "12181": "Medical education/training",
    "12182": "Medical research",
    "12191": "Medical services",
    "12196": "Health statistics and data",
    "12220": "Basic health care",
    "12230": "Basic health infrastructure",
    "12240": "Basic nutrition",
    "12250": "Infectious disease control",
    "12261": "Health education",
    "12262": "Malaria control",
    "12263": "Tuberculosis control",
    "12264": "COVID-19 control",
    "12281": "Health personnel development",
    "12310": "NCDs control, general",
    "12320": "Tobacco use control",
    "12330": "Control of harmful use of alcohol and drugs",
    "12340": "Promotion of mental health and well-being",
    "12350": "Other prevention and treatment of NCDs",
    "12382": "Research for prevention and control of NCDs",
    "13010": "Population policy and administrative management",
    "13020": "Reproductive health care",
    "13030": "Family planning",
    "13040": "STD control including HIV/AIDS",
    "13081": "Personnel development for population and reproductive health",
    "13096": "Population statistics and data",
    "16064": "Social mitigation of HIV/AIDS",
}

# Vocabulary 2 is the DAC 3-digit category. 120 is Health, total.
BROAD_HEALTH_CATEGORY = {"120": "Health, total"}

TRANSACTION_TYPE_NAMES = {
    "1": "Incoming funds",
    "2": "Commitment",
    "3": "Disbursement",
    "4": "Expenditure",
    "5": "Interest repayment",
    "6": "Loan repayment",
    "7": "Reimbursement",
    "8": "Purchase of equity",
    "9": "Sale of equity",
    "11": "Incoming commitment",
    "12": "Outgoing pledge",
    "13": "Incoming pledge",
}

ACTIVITY_STATUS_NAMES = {
    "1": "Pipeline / identification",
    "2": "Implementation",
    "3": "Finalisation",
    "4": "Closed",
    "5": "Cancelled",
    "6": "Suspended",
}
