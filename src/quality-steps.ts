// The shop's own quality steps, copied from Odoo's control points on Dec 3, 2026. Cut, assembly and take off steps follow the operation; door steps follow the door.
export interface QStep { title: string; passFail: boolean; how: string[] }
export const QUALITY_STEPS: Record<string, QStep[]> = {
 "Complete Take Off": [
  {
   "title": "Complete Take Off",
   "passFail": true,
   "how": [
    "Receive the take off from Chase, or via Odoo Receipt work order / Pull the correct part numbers, quantities and from the correct job stock to match the requests on the take offs. Load the parts onto a cart separated by part numbers as much as possible. / Deliver the full take off order to the cutting department"
   ]
  }
 ],
 "Cut Curtain Wall Material": [
  {
   "title": "Verify Material Delivery",
   "passFail": true,
   "how": [
    "Confirm that the part numbers and quantities match the take-off. / If parts are missing or incorrect, contact Shipping & Receiving before cutting begins."
   ]
  },
  {
   "title": "Request and Review Drops",
   "passFail": false,
   "how": [
    "Ask if any drops are available for this job. / Add valid drops to the machine inventory and plan to include them in your cut optimization."
   ]
  },
  {
   "title": "Inspect Material for Damage",
   "passFail": true,
   "how": [
    "While loading material onto the machine, check for scratches or dents missed during QC. / If usable portions remain, plan cuts accordingly to avoid waste"
   ]
  },
  {
   "title": "Cut with Precision",
   "passFail": false,
   "how": [
    "Begin cutting stock into fabricated parts. / Target cut length accuracy: ±1/16\" is acceptable occasionally, but if every piece is off by 1/16\", calibration or data needs to be checked. / Hole and routing tolerances must be within ±1/32\"."
   ]
  },
  {
   "title": "Verify Hole Placement",
   "passFail": true,
   "how": [
    "Physically confirm that all hole placements match the fab sheets provided by using a \"jig\" / Check 1 or 2 verticals approximately every 10 stock lengths."
   ]
  },
  {
   "title": "Finish Prep and Labeling",
   "passFail": false,
   "how": [
    "Measure each piece and check it off the fab sheet. / Deburr, clean, label, and neatly stack parts for Assembly"
   ]
  },
  {
   "title": "Communicate with Management",
   "passFail": false,
   "how": [
    "Once all pieces are cut and prepped, notify Fabrication and Assembly Management to confirm where the cut pieces should be delivered or staged as well as let everyone know that the frames are ready for assembly."
   ]
  }
 ],
 "Cut Storefront Material": [
  {
   "title": "Verify Material Delivery",
   "passFail": true,
   "how": [
    "Confirm that the part numbers and quantities match the take-off. / If parts are missing or incorrect, contact Shipping & Receiving before cutting begins."
   ]
  },
  {
   "title": "Request and Review Drops",
   "passFail": false,
   "how": [
    "Ask if any drops are available for this job. / Add valid drops to the machine inventory and plan to include them in your cut optimization."
   ]
  },
  {
   "title": "Inspect Material for Damage",
   "passFail": true,
   "how": [
    "While loading material onto the machine, check for scratches or dents missed during QC. / If usable portions remain, plan cuts accordingly to avoid waste"
   ]
  },
  {
   "title": "Cut with Precision",
   "passFail": false,
   "how": [
    "Begin cutting stock into fabricated parts. / Target cut length accuracy: ±1/16\" is acceptable occasionally, but if every piece is off by 1/16\", calibration or data needs to be checked. / Hole and routing tolerances must be within ±1/32\"."
   ]
  },
  {
   "title": "Verify Hole Placement",
   "passFail": true,
   "how": [
    "Physically confirm that all hole placements match the fab sheets provided by using a \"jig\" / Check 1 or 2 verticals approximately every 10 stock lengths."
   ]
  },
  {
   "title": "Finish Prep and Labeling",
   "passFail": false,
   "how": [
    "Measure each piece and check it off the fab sheet. / Deburr, clean, label, and neatly stack parts for Assembly"
   ]
  },
  {
   "title": "Notify Management",
   "passFail": false,
   "how": [
    "Once all pieces are cut and prepped, notify the manager of the assembly department and the fabrication manager. / Confirm where the cut pieces should be delivered or staged."
   ]
  }
 ],
 "Cut Cassette Material": [
  {
   "title": "Verify Material Delivery",
   "passFail": true,
   "how": [
    "Confirm that the part numbers and quantities match the take-off. / If parts are missing or incorrect, contact Shipping & Receiving before cutting begins."
   ]
  },
  {
   "title": "Request and Review Drops",
   "passFail": false,
   "how": [
    "Ask if any drops are available for this job. / Add valid drops to the machine inventory and plan to include them in your cut optimization."
   ]
  },
  {
   "title": "Inspect Material for Damage",
   "passFail": true,
   "how": [
    "While loading material onto the machine, check for scratches or dents missed during QC. / If usable portions remain, plan cuts accordingly to avoid waste"
   ]
  },
  {
   "title": "Cut with Precision",
   "passFail": false,
   "how": [
    "Begin cutting stock into fabricated parts. / Target cut length accuracy: ±1/16\" is acceptable occasionally, but if every piece is off by 1/16\", calibration or data needs to be checked. / Hole and routing tolerances must be within ±1/32\"."
   ]
  },
  {
   "title": "Verify Hole Placement",
   "passFail": true,
   "how": [
    "Physically confirm that all hole placements match the fab sheets provided by using a \"jig\" / Check 1 or 2 verticals approximately every 10 stock lengths."
   ]
  },
  {
   "title": "Finish Prep and Labeling",
   "passFail": false,
   "how": [
    "Measure each piece and check it off the fab sheet. / Deburr, clean, label, and neatly stack parts for Assembly"
   ]
  },
  {
   "title": "Notify Management",
   "passFail": false,
   "how": [
    "Once all pieces are cut and prepped, notify the manager of the assembly department and the fabrication manager. / Confirm where the cut pieces should be delivered or staged."
   ]
  }
 ],
 "End Mill": [
  {
   "title": "Mill all Parts",
   "passFail": true,
   "how": []
  }
 ],
 "Vinyl and Bundling": [
  {
   "title": "Install Gasket",
   "passFail": false,
   "how": [
    "Install vertical and horizontal gaskets as specified in the fab sheets. Ensure all gaskets are pressed firmly into their channel and leave between 8\" and 12\" excess vinyl on each end. Apply vinyl to pressure plate as well if applicable"
   ]
  }
 ],
 "Assemble Curtain Wall": [
  {
   "title": "Retrieve Fab Sheets and Shop Drawings",
   "passFail": false,
   "how": [
    "Obtain fabrication sheets and shop drawings from Automations department or Fabrication Manager before beginning assembly."
   ]
  },
  {
   "title": "Review Non-Standard Details",
   "passFail": false,
   "how": [
    "Check for any non-standard fabrication details, special field conditions, or atypical installation instructions. Call out anything unusual to the assembly team before they begin."
   ]
  },
  {
   "title": "Assemble Frames",
   "passFail": false,
   "how": [
    "Assemble frames based on the fab sheets and shop drawings. Follow all fabrication instructions carefully, and ensure all parts are oriented and installed correctly"
   ]
  },
  {
   "title": "Install Mullion Gaskets",
   "passFail": false,
   "how": [
    "Install vertical and horizontal gaskets as specified in the fab sheets. Ensure all gasket ends are pressed firmly and trimmed clean."
   ]
  },
  {
   "title": "Clean Assembled Frames",
   "passFail": false,
   "how": [
    "Clean all visible surfaces of assembled frames. Remove aluminum dust, fingerprints, oil, and adhesive residue."
   ]
  }
 ],
 "Assemble Storefronts": [
  {
   "title": "Retrieve Fab Sheets and Shop Drawings",
   "passFail": false,
   "how": [
    "Obtain fabrication sheets and shop drawings from Automations department or Fabrication Manager before beginning assembly."
   ]
  },
  {
   "title": "Review Non-Standard Details",
   "passFail": false,
   "how": [
    "Check for any non-standard fabrication details, special field conditions, or atypical installation instructions. Call out anything unusual to the assembly team before they begin."
   ]
  },
  {
   "title": "Assemble Frames",
   "passFail": false,
   "how": [
    "Assemble frames based on the fab sheets and shop drawings. Follow all fabrication instructions carefully, and ensure all parts are oriented and installed correctly"
   ]
  },
  {
   "title": "Install Mullion Gaskets",
   "passFail": false,
   "how": [
    "Install vertical and horizontal gaskets as specified in the fab sheets. Ensure all gasket ends are pressed firmly and trimmed clean."
   ]
  },
  {
   "title": "Clean Assembled Frames",
   "passFail": false,
   "how": [
    "Clean all visible surfaces of assembled frames. Remove aluminum dust, fingerprints, oil, and adhesive residue."
   ]
  }
 ],
 "Assemble Cassette": [
  {
   "title": "Retrieve Fab Sheets and Shop Drawings",
   "passFail": false,
   "how": [
    "Obtain fabrication sheets and shop drawings from Automations department or Fabrication Manager before beginning assembly."
   ]
  },
  {
   "title": "Review Non-Standard Details",
   "passFail": false,
   "how": [
    "Check for any non-standard fabrication details, special field conditions, or atypical installation instructions. Call out anything unusual to the assembly team before they begin."
   ]
  },
  {
   "title": "Assemble Frames",
   "passFail": false,
   "how": [
    "Assemble frames based on the fab sheets and shop drawings. Follow all fabrication instructions carefully, and ensure all parts are oriented and installed correctly"
   ]
  },
  {
   "title": "Install Mullion Gaskets",
   "passFail": false,
   "how": [
    "Install vertical and horizontal gaskets as specified in the fab sheets. Ensure all gasket ends are pressed firmly and trimmed clean."
   ]
  },
  {
   "title": "Clean Assembled Frames",
   "passFail": false,
   "how": [
    "Clean all visible surfaces of assembled frames. Remove aluminum dust, fingerprints, oil, and adhesive residue."
   ]
  }
 ],
 "Doors": [
  {
   "title": "Verify Door Slabs",
   "passFail": false,
   "how": [
    "Verify that the correct doors are on the cart and that the door numbers match the door numbers requested in the given sequence."
   ]
  },
  {
   "title": "Open Door Frame",
   "passFail": false,
   "how": [
    "Remove all packaging from door frames and save as much of it as needed to be used to package doors or used in the department in any other way needed later on. Keep all pieces together for each door frame and place them on a cart. Make sure to label the cart with the job name and have a way to identify the door number associated with each frame."
   ]
  },
  {
   "title": "Unwrap",
   "passFail": false,
   "how": [
    "Remove all packaging from door slabs and save as much of it as possible to be re-applied to that same door number later on when you are done with the door."
   ]
  },
  {
   "title": "Measure",
   "passFail": false,
   "how": [
    "Measure each door to get the exact width, height  and thickness. Also include the width of the stiles and rails of the door."
   ]
  },
  {
   "title": "Install Hardware",
   "passFail": false,
   "how": [
    "Clean up any preps from the rhino that need manual modification, drill all pending holes and install all relevant hardware per the hardware schedule and the templates."
   ]
  },
  {
   "title": "Package Door",
   "passFail": true,
   "how": [
    "Cover the door in protective cardboard as needed and wrap the door in plastic wrap to prepare it for delivery to the field."
   ]
  },
  {
   "title": "Deliver Door",
   "passFail": false,
   "how": [
    "Load the correct doors onto a cart and deliver it to the door department. Make sure to get the exact doors that have been requested per the sequence by matching the door numbers."
   ]
  },
  {
   "title": "Deliver Door Frames",
   "passFail": false,
   "how": [
    "Once a take off of storefront material for a new job has been issued this is a good sign that it is time to take the door frames to the door department to have them prepped in time to be assembled with the frames they go in.",
    "Otherwise look for an email or request from the door department manager to deliver door frames.",
    "Make sure to get the exact door frames that have been requested by matching the job name and door numbers."
   ]
  }
 ]
};
